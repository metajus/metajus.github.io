// ============================================================
// MetaJus — Pedidos do Balcão (dentro da Área de Atendimentos)
//  • Diligência: a recepção registra o pedido do advogado/parte e o app
//    descobre sozinho para quem vai (sequencial no Cartório, regras do Gabinete)
//  • Atendimento com o Magistrado: advogado/parte quer falar com o juiz
//  • Mensagem ao Magistrado: recado direto para o juiz
//  • Extrato: tudo fica guardado (quem pediu, para quem foi, quem cumpriu e quando)
//  • Avisos no celular (Web Push) — o juiz só recebe o que é direcionado a ele
// ============================================================
(function () {
  const { esc, $, $$ } = UI;
  const ic = UI.ic;
  const MAG = 'Magistrado(a)', CHEFE = 'Chefe de Secretaria';
  const CARGOS = [MAG, CHEFE, 'Analista Judiciário', 'Técnico Judiciário', 'Assessor(a)', 'Estagiário(a)', 'Cedido(a)', 'Outro'];
  const AREAS = ['Cível', 'Criminal', 'Família e Sucessões', 'Infância e Juventude', 'Saúde', 'Medida Protetiva', 'Fazenda Pública', 'Juizado Especial'];
  const BASE = new Set(['Cível', 'Criminal']);
  const ASSUNTOS = {
    diligencia: ['Andamento do processo', 'Cumprir decisão', 'Despacho / decisão (concluso)', 'Outro'],
    magistrado: ['Despachar', 'Conversar sobre o processo', 'Outro']
  };
  const QUEM = ['Advogado(a)', 'Parte sem advogado', 'Outro'];
  const RESP_JUIZ = [
    { s: 'cumprida', t: 'Pode entrar', ic: '✅' },
    { s: 'andamento', t: 'Estou em audiência, falo no intervalo', ic: '⏸️' },
    { s: 'andamento', t: 'Aguarde, aviso por aqui', ic: '⏳' },
    { s: 'recusada', t: 'Hoje não é possível, peça para agendar', ic: '📅' }
  ];
  const RESP_PARTE = { s: 'recusada', t: 'Não atendo parte sem advogado, encaminhar à Defensoria', ic: '🔁' };
  const RESP_MSG = [{ s: 'cumprida', t: 'Ciente', ic: '👍' }, { s: 'cumprida', t: 'Pode vir ao gabinete', ic: '🚪' }];
  const TIPO_TXT = { diligencia: 'Diligência', magistrado: 'Atendimento com o Magistrado', mensagem: 'Mensagem ao Magistrado', equipe: 'Mensagem à equipe' };
  const tipoTxt = (r) => r.destino === 'Equipe' ? TIPO_TXT.equipe : TIPO_TXT[r.tipo];
  const ST = {
    pendente: ['Pendente', 'alerta'], andamento: ['Em andamento', 'andamento'], cumprida: ['Cumprida', 'ok'],
    recusada: ['Respondida', 'resp'], cancelada: ['Cancelada', 'canc']
  };
  const rotSt = (r) => r.destino === 'Equipe' ? (r.status === 'cancelada' ? 'Cancelada' : r.status === 'cumprida' ? 'Todos cientes' : 'Enviada')
    : r.tipo === 'magistrado' && r.status === 'cumprida' ? 'Liberado' : r.tipo === 'mensagem' && r.status === 'cumprida' ? 'Respondida' : ST[r.status][0];
  const aberto = (r) => r.status === 'pendente' || r.status === 'andamento';

  const C = () => App.ctx;
  const S = () => App.ctx.S;
  const eu = () => S().perfil;
  const ehMag = (u) => !!u && u.cargo === MAG;
  const ehChefe = () => eu().role === 'admin' || eu().cargo === CHEFE;
  const nome = (id) => C().nomeUsuario(id);
  const magistrados = () => S().usuarios.filter((u) => u.status === 'aprovado' && ehMag(u));

  // ---------------- Quem é responsável pelo pedido ----------------
  function paraMim(r, u) {
    u = u || eu();
    if ((r.destinatarios || []).includes(u.id)) return true;
    if (r.destino === 'Equipe') return !(r.destinatarios || []).length && !ehMag(u) && r.autor_id !== u.id;
    if ((r.destinatarios || []).length || r.destino === 'Magistrado' || ehMag(u)) return false;
    return u.setor === r.destino || u.setor === 'Híbrido';
  }
  const ciente = (r, id) => (r.historico || []).some((h) => h.por === id && h.status === 'ciente');
  // Ainda falta eu fazer algo neste pedido?
  const pendenteParaMim = (r) => paraMim(r) && (r.destino === 'Equipe' ? r.status !== 'cancelada' && !ciente(r, eu().id) : aberto(r));
  const podeResponder = (r) => r.destino === 'Equipe' ? pendenteParaMim(r)
    : aberto(r) && (paraMim(r) || (ehChefe() && !ehMag(eu()) && r.destino !== 'Magistrado'));
  const podeEquipe = () => eu().role === 'admin' || eu().cargo === CHEFE || ehMag(eu());

  function contar() {
    const ps = S().pedidos || [];
    const visto = lerVisto();
    const paraMimAbertos = ps.filter(pendenteParaMim).length;
    const respostas = ps.filter((r) => r.autor_id === eu().id && r.destino !== 'Equipe' && r.respondido_por && r.respondido_por !== eu().id && r.atualizado_em > visto).length;
    return { paraMim: paraMimAbertos, respostas, total: paraMimAbertos + respostas };
  }
  function lerVisto() { try { return localStorage.getItem('mj_bc_visto_' + eu().id) || ''; } catch (_) { return ''; } }
  function marcarVisto() { try { localStorage.setItem('mj_bc_visto_' + eu().id, new Date().toISOString()); } catch (_) {} }

  // Áreas do processo pela planilha do SAJ (fluxo, classe e assunto)
  function areasDoProcesso(fluxo, classe, assunto) {
    const f = fluxo || '', c = classe || '', a = assunto || '';
    const out = new Set();
    if (/criminal|juiz das garantias/i.test(f)) out.add('Criminal'); else if (f || c) out.add('Cível');
    if (/medidas?\s+protetivas?/i.test(c)) { out.add('Medida Protetiva'); out.add('Criminal'); out.delete('Cível'); }
    if (/alimentos|div[óo]rcio|guarda de fam|uni[ãa]o est[áa]vel|paternidade|invent[áa]rio|arrolamento|interdi|curatela|alvar[áa]|registro civil/i.test(c) && !/inf[âa]ncia/i.test(c)) out.add('Família e Sucessões');
    if (/inf[âa]ncia|ato infracional|medida de prote[çc][ãa]o|ado[çc][ãa]o/i.test(c)) out.add('Infância e Juventude');
    if (!/perigo para a vida/i.test(a) && /sa[úu]de|medicament|hospitalar|home\s*care/i.test(a)) out.add('Saúde');
    if (/execu[çc][ãa]o fiscal|fazenda p[úu]blica|improbidade|mandado de seguran/i.test(c)) out.add('Fazenda Pública');
    if (/juizado especial/i.test(c)) out.add('Juizado Especial');
    return [...out];
  }

  // Número: aceita com ou sem pontuação (20 dígitos)
  function normNum(v) {
    v = String(v || '').trim();
    const m = v.match(Parser.RE_CNJ); if (m) return m[0];
    const d = v.replace(/\D/g, '');
    if (d.length === 20) return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
    return null;
  }

  // Procura o processo nas planilhas que já alimentam o app
  async function buscarProcesso(numero) {
    const base = numero.slice(0, 25);
    if (!S().processos || !S().processos.length) { try { await C().carregar('processos'); } catch (_) {} }
    const p = (S().processos || []).find((x) => x.numero === numero) || (S().processos || []).find((x) => x.numero.slice(0, 25) === base);
    let filas = [];
    try { filas = await DB.filasDosNumeros([...new Set([numero, base])]); } catch (_) {}
    let seq = p && p.sequencial != null ? p.sequencial : null, origemSeq = p && seq != null ? 'Processos Parados' : '';
    if (seq == null) { try { seq = await DB.sequencialNasListas([...new Set([numero, base])]); if (seq != null) origemSeq = 'Listas de Cumprimento'; } catch (_) {} }
    const nomesFilas = [...new Set([...(p && p.fila ? [p.fila] : []), ...filas.map((f) => f.fila)])];
    const concluso = nomesFilas.some((f) => /^\s*\d*\s*-?\s*concluso/i.test(f));
    const local = concluso ? 'Gabinete' : (p && p.local) || (nomesFilas.length ? 'Cartório' : null);
    const f0 = filas.find((f) => f.classe || f.fluxo) || {};
    const areas = areasDoProcesso(f0.fluxo || (p && p.fluxo), f0.classe, f0.assunto);
    return { numero, achou: !!(p || filas.length), sequencial: seq, origemSeq, local, filas: nomesFilas, areas, classe: f0.classe || '' };
  }

  // Para quem vai a diligência
  function destinatarios(destino, seq, areas) {
    const equipe = S().usuarios.filter((u) => u.status === 'aprovado' && !ehMag(u) && u.cargo_pedido !== MAG &&
      (u.setor === destino || u.setor === 'Híbrido'));
    if (destino === 'Cartório') {
      if (seq == null) return { ids: [], porque: 'Não encontrei o sequencial deste processo nas planilhas: vai para todo o Cartório.' };
      const d = equipe.filter((u) => (u.sequenciais || []).includes(seq));
      return d.length ? { ids: d.map((u) => u.id), porque: `Sequencial ${seq}.` }
        : { ids: [], porque: `Ninguém do Cartório está com o final ${seq}: vai para todo o Cartório.` };
    }
    // Gabinete: cada pessoa pode ter finais e/ou áreas; vazio = recebe tudo
    const ar = new Set(areas || []);
    const nota = (u) => {
      const fin = u.sequenciais || [], as = u.areas || [];
      if (fin.length && (seq == null || !fin.includes(seq))) return -1;
      if (as.length) {
        const bate = as.filter((a) => ar.has(a));
        if (!bate.length) return -1;
        return bate.some((a) => !BASE.has(a)) ? 3 : 2;
      }
      return fin.length ? 1 : 0;
    };
    const comNota = equipe.map((u) => ({ u, n: nota(u) })).filter((x) => x.n >= 0);
    const config = equipe.filter((u) => (u.sequenciais || []).length || (u.areas || []).length);
    if (!comNota.length || !config.length) return { ids: [], porque: config.length ? 'Nenhuma regra do Gabinete serve para este processo: vai para todo o Gabinete.' : 'Vai para todo o Gabinete.' };
    const max = Math.max(...comNota.map((x) => x.n));
    // quem tem regra específica que bate tem preferência sobre quem "recebe tudo"
    const escolhidos = comNota.filter((x) => x.n === max || (max <= 1 && x.n >= 0));
    const regras = [];
    if (seq != null) regras.push('sequencial ' + seq);
    if (ar.size) regras.push([...ar].join(', '));
    return { ids: escolhidos.map((x) => x.u.id), porque: 'Pelas regras do Gabinete' + (regras.length ? ' (' + regras.join(' · ') + ')' : '') + '.' };
  }

  // ---------------- Tela ----------------
  const est = { aba: null, tipo: null, filtro: 'abertos', escopo: 'meus', busca: '', info: null, foco: null };
  let relogio = null;

  async function tela() {
    const q = C().consultaHash();
    est.aba = q.get('aba') || est.aba || (ehMag(eu()) ? 'para' : 'novo');
    est.foco = q.get('id') ? Number(q.get('id')) : null;
    if (est.foco) { est.aba = q.get('aba') || 'para'; est.filtro = 'todos'; est.busca = ''; }
    UI.topo(ehMag(eu()) ? 'Pedidos de atendimento' : 'Pedidos do Balcão', 'Diligências e atendimento com o magistrado', true);
    UI.render('<div class="carregando">Carregando…</div>');
    await C().carregar('usuarios', 'balcao');
    desenhar();
    clearInterval(relogio);
    relogio = setInterval(async () => {
      if (!/^#\/balcao/.test(location.hash)) { clearInterval(relogio); return; }
      if (document.querySelector('.bc-form :focus, .bc-resp:focus')) return; // não atrapalha quem está digitando
      try { await C().carregar('balcao'); if (est.aba !== 'novo') desenharLista(); } catch (_) {}
    }, 30000);
  }

  function desenhar() {
    const n = contar();
    const mag = ehMag(eu());
    UI.render(`
      <section class="balcao">
        ${UI.ajuda('balcao', mag ? 'Como funciona' : 'Como usar os Pedidos do Balcão', mag ? [
          'Aqui chegam os <b>pedidos de atendimento</b> (advogado ou parte que quer falar com o senhor) e as <b>mensagens diretas</b> da equipe.',
          'Responda com <b>um toque</b> nas respostas prontas, ou escreva outra resposta. A recepção é avisada na hora.',
          'No celular, ative os <b>avisos</b> abaixo: o senhor só recebe aviso do que for direcionado ao senhor.'
        ] : [
          'Em <b>Novo pedido</b>, escolha o tipo, digite o número do processo e o que a pessoa pediu.',
          'O app procura o processo nas planilhas e já mostra <b>para quem vai</b> (pelo sequencial ou pelas regras do Gabinete). Se precisar, troque.',
          'Quem recebe marca <b>Em andamento</b> ou <b>Cumprida</b>. A resposta aparece para você em <b>Extrato</b> (e no celular, se os avisos estiverem ligados).'
        ])}
        <div id="bcAvisos"></div>
        <div class="abas" id="bcAbas">
          ${!mag || podeEquipe() ? `<button class="aba${est.aba === 'novo' ? ' on' : ''}" data-v="novo">${mag ? 'Enviar mensagem' : 'Novo pedido'}</button>` : ''}
          <button class="aba${est.aba === 'para' ? ' on' : ''}" data-v="para">Para mim${n.paraMim ? ` <span class="bc-n">${n.paraMim}</span>` : ''}</button>
          <button class="aba${est.aba === 'extrato' ? ' on' : ''}" data-v="extrato">Extrato${n.respostas ? ` <span class="bc-n">${n.respostas}</span>` : ''}</button>
        </div>
        <div id="bcCorpo"></div>
      </section>`);
    $('#bcAbas').addEventListener('click', (e) => {
      const b = e.target.closest('.aba'); if (!b) return;
      est.aba = b.dataset.v; est.foco = null;
      history.replaceState(null, '', '#/balcao?aba=' + est.aba);
      desenhar();
    });
    cartaoAvisos($('#bcAvisos'), true);
    if (est.aba === 'novo' && (!mag || podeEquipe())) desenharNovo(); else desenharLista();
  }

  // ---------------- Novo pedido ----------------
  function chips(nomeGrupo, opcoes, atual) {
    return `<div class="bc-chips" data-grupo="${nomeGrupo}">${opcoes.map((o) =>
      `<button type="button" class="chip bc-chip${o === atual ? ' on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  }
  const valorChip = (grupo) => { const b = $(`.bc-chips[data-grupo="${grupo}"] .chip.on`); return b ? b.dataset.v : ''; };

  function desenharNovo() {
    const corpo = $('#bcCorpo');
    if (!est.tipo && ehMag(eu())) est.tipo = 'equipe';
    if (!est.tipo) {
      corpo.innerHTML = `
        <p class="dica">O que a pessoa no balcão precisa?</p>
        <div class="bc-tipos">
          <button class="cartao bc-tipo" data-t="diligencia"><span class="mod-ic">${ic('prancheta')}</span><span><b>Diligência</b><small>Andamento, cumprir decisão, despacho… vai para o servidor ou assessor responsável</small></span></button>
          <button class="cartao bc-tipo" data-t="magistrado"><span class="mod-ic">${ic('balanca')}</span><span><b>Atendimento com o Magistrado</b><small>Advogado ou parte quer despachar ou conversar com o juiz</small></span></button>
          <button class="cartao bc-tipo" data-t="mensagem"><span class="mod-ic">${ic('sino')}</span><span><b>Mensagem ao Magistrado</b><small>Recado direto para o juiz (chefia, cartório, recepção)</small></span></button>
          ${podeEquipe() ? `<button class="cartao bc-tipo" data-t="equipe"><span class="mod-ic">${ic('pessoa')}</span><span><b>Mensagem à equipe</b><small>Para uma pessoa, algumas ou a equipe toda. Cada um marca "Ciente"</small></span></button>` : ''}
        </div>`;
      corpo.querySelectorAll('.bc-tipo').forEach((b) => b.addEventListener('click', () => { est.tipo = b.dataset.t; est.info = null; desenharNovo(); }));
      return;
    }
    const t = est.tipo;
    if (t === 'equipe') return desenharEquipe(corpo);
    const juizes = magistrados();
    if (t !== 'diligencia' && !juizes.length) {
      corpo.innerHTML = `<div class="cartao"><p><b>Nenhum magistrado cadastrado no app ainda.</b></p><p class="dica">Quando o juiz tiver acesso e o administrador marcar o cargo dele como <b>Magistrado(a)</b>, esta opção funciona.</p>
        <button class="btn secundario" id="bcVolta">Voltar</button></div>`;
      $('#bcVolta').addEventListener('click', () => { est.tipo = null; desenharNovo(); });
      return;
    }
    const selJuiz = juizes.length > 1
      ? `<label>Magistrado(a)<select id="bcJuiz">${juizes.map((u) => `<option value="${u.id}">${esc(u.nome)}</option>`).join('')}</select></label>`
      : `<input type="hidden" id="bcJuiz" value="${juizes[0] ? juizes[0].id : ''}">${juizes[0] ? `<p class="dica">Para: <b>${esc(juizes[0].nome)}</b></p>` : ''}`;
    corpo.innerHTML = `
      <form class="cartao bc-form" id="bcForm" autocomplete="off">
        <div class="cartao-cab"><h3>${ic(t === 'diligencia' ? 'prancheta' : t === 'magistrado' ? 'balanca' : 'sino')} ${TIPO_TXT[t]}</h3>
          <button type="button" class="btn mini" id="bcTroca">Trocar</button></div>
        ${t !== 'diligencia' ? selJuiz : ''}
        <label>Número do processo${t === 'mensagem' ? ' (se houver)' : ''}
          <input id="bcNum" inputmode="numeric" placeholder="0000000-00.0000.8.02.0034" ${t === 'mensagem' ? '' : 'required'}></label>
        <div id="bcInfo"></div>
        ${t === 'mensagem' ? `
          <label>Mensagem<textarea id="bcObs" maxlength="600" required placeholder="Escreva o recado para o(a) magistrado(a)"></textarea></label>` : `
          <div class="rotulo">${t === 'magistrado' ? 'Quem quer falar' : 'Quem pediu'}</div>
          ${chips('quem', QUEM, 'Advogado(a)')}
          <div class="grade2">
            <label>Nome<input id="bcNome" maxlength="120" placeholder="Nome de quem pediu"></label>
            <label id="bcOabL">OAB<input id="bcOab" maxlength="30" placeholder="Ex.: AL 12345"></label>
          </div>
          <div id="bcParte"></div>
          <div class="rotulo">${t === 'magistrado' ? 'Assunto' : 'O que foi pedido'}</div>
          ${chips('assunto', ASSUNTOS[t], ASSUNTOS[t][0])}
          <label>Observação (opcional)<textarea id="bcObs" maxlength="600" placeholder="${t === 'magistrado' ? 'Ex.: pedido de liminar, urgência…' : 'Ex.: o que está faltando, prazo, urgência…'}"></textarea></label>`}
        ${t === 'diligencia' ? '<div id="bcPara" class="bc-para"></div>' : ''}
        <button class="btn primario" type="submit">${ic('enviar')} Enviar</button>
      </form>`;
    $('#bcTroca').addEventListener('click', () => { est.tipo = null; desenharNovo(); });
    $$('.bc-chips').forEach((g) => g.addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      $$('.chip', g).forEach((x) => x.classList.toggle('on', x === b));
      if (g.dataset.grupo === 'quem') { $('#bcOabL').style.display = b.dataset.v === 'Advogado(a)' ? '' : 'none'; avisoParte(); }
      if (g.dataset.grupo === 'assunto' && t === 'diligencia') desenharPara();
    }));
    if ($('#bcJuiz') && $('#bcJuiz').tagName === 'SELECT') $('#bcJuiz').addEventListener('change', avisoParte);
    let ultimo = '';
    const conferir = async () => {
      const n = normNum($('#bcNum').value);
      if (!n) { if (!$('#bcNum').value.trim()) { est.info = null; $('#bcInfo').innerHTML = ''; desenharPara(); } return; }
      if (n === ultimo) return; ultimo = n;
      $('#bcNum').value = n;
      $('#bcInfo').innerHTML = '<p class="dica">Procurando o processo nas planilhas…</p>';
      est.info = await buscarProcesso(n);
      if (normNum($('#bcNum').value) !== n) return;
      const i = est.info;
      $('#bcInfo').innerHTML = i.achou ? `<div class="bc-achou">${ic('check')}<div>
          ${i.sequencial != null ? `<b>Sequencial ${i.sequencial}</b>` : '<b>Sem sequencial nas planilhas</b>'} · ${esc(i.local || '—')}
          ${i.areas.length ? ' · ' + esc(i.areas.join(', ')) : ''}
          ${i.filas.length ? `<small>Fila: ${esc(i.filas.slice(0, 2).join('; '))}${i.filas.length > 2 ? '…' : ''}</small>` : ''}</div></div>`
        : `<div class="bc-achou nao">${ic('busca')}<div><b>Processo não encontrado nas planilhas do app.</b><small>Confira o número. Se estiver certo, escolha abaixo para quem enviar.</small></div></div>`;
      desenharPara();
    };
    $('#bcNum').addEventListener('input', () => { if (normNum($('#bcNum').value)) conferir(); });
    $('#bcNum').addEventListener('blur', conferir);
    if (t === 'diligencia') desenharPara();
    avisoParte();
    $('#bcForm').addEventListener('submit', enviar);
  }

  function avisoParte() {
    const box = $('#bcParte'); if (!box || est.tipo !== 'magistrado') return;
    const j = S().usuarios.find((u) => u.id === ($('#bcJuiz') || {}).value);
    box.innerHTML = valorChip('quem') === 'Parte sem advogado' && j && j.aceita_parte === false
      ? `<p class="aviso-m2">${ic('ajuda')} <span><b>${esc(j.nome)}</b> informou que não atende parte sem advogado. Você ainda pode enviar, se for o caso.</span></p>` : '';
  }

  // Bloco "Para quem vai" da diligência
  function desenharPara() {
    const box = $('#bcPara'); if (!box) return;
    const i = est.info;
    const assunto = valorChip('assunto');
    let destino = $('#bcDest') ? $('#bcDest').value : null;
    const sugerido = /concluso/i.test(assunto) ? 'Gabinete' : (i && i.local) || 'Cartório';
    if (!destino || !box.dataset.mexeu) destino = sugerido;
    const d = destinatarios(destino, i ? i.sequencial : null, i ? i.areas : []);
    const equipe = S().usuarios.filter((u) => u.status === 'aprovado' && !ehMag(u) && (u.setor === destino || u.setor === 'Híbrido'));
    const sel = new Set(d.ids);
    box.innerHTML = `
      <div class="rotulo">Para quem vai</div>
      <label>Setor<select id="bcDest"><option${destino === 'Cartório' ? ' selected' : ''}>Cartório</option><option${destino === 'Gabinete' ? ' selected' : ''}>Gabinete</option></select></label>
      <p class="dica">${esc(d.porque)}${d.ids.length ? ' Já marquei quem deve receber; você pode marcar mais pessoas.' : ''}</p>
      ${listaPessoas(equipe, sel, !d.ids.length, 'Todo o ' + destino)}`;
    $('#bcDest').addEventListener('change', () => { box.dataset.mexeu = '1'; desenharPara(); });
    ligarListaPessoas(box);
  }

  // Lista para marcar pessoas (1, várias ou o grupo todo)
  function listaPessoas(pessoas, marcados, todos, rotTodos) {
    return `<div class="bc-pessoas">
      <label class="check bc-todos"><input type="checkbox" class="bc-p-todos"${todos ? ' checked' : ''}> <b>${esc(rotTodos)}</b></label>
      <div class="bc-p-lista${todos ? ' apagada' : ''}">${pessoas.map((u) => `<label class="check"><input type="checkbox" class="bc-p" value="${u.id}"${marcados.has(u.id) ? ' checked' : ''}${todos ? ' disabled' : ''}> ${esc(u.nome)}${u.cargo ? ` <small>${esc(u.cargo)}</small>` : ''}</label>`).join('') || '<p class="dica">Ninguém cadastrado neste setor.</p>'}</div>
    </div>`;
  }
  function ligarListaPessoas(box) {
    const t = $('.bc-p-todos', box); if (!t) return;
    t.addEventListener('change', () => {
      $('.bc-p-lista', box).classList.toggle('apagada', t.checked);
      $$('.bc-p', box).forEach((c) => { c.disabled = t.checked; });
    });
  }
  // [] = grupo todo; null = ninguém marcado
  function lerPessoas(box) {
    if ($('.bc-p-todos', box).checked) return [];
    const ids = $$('.bc-p:checked', box).map((c) => c.value);
    return ids.length ? ids : null;
  }

  function desenharEquipe(corpo) {
    const pessoas = S().usuarios.filter((u) => u.status === 'aprovado' && !ehMag(u) && u.id !== eu().id)
      .sort((a, b) => (a.setor + a.nome).localeCompare(b.setor + b.nome));
    corpo.innerHTML = `
      <form class="cartao bc-form" id="bcForm" autocomplete="off">
        <div class="cartao-cab"><h3>${ic('pessoa')} Mensagem à equipe</h3>${ehMag(eu()) ? '' : '<button type="button" class="btn mini" id="bcTroca">Trocar</button>'}</div>
        <div class="rotulo">Para quem</div>
        <div id="bcEqPara">${listaPessoas(pessoas, new Set(), true, 'Toda a equipe')}</div>
        <label>Número do processo (se houver)<input id="bcNum" inputmode="numeric" placeholder="0000000-00.0000.8.02.0034"></label>
        <label>Mensagem<textarea id="bcObs" maxlength="600" required placeholder="Ex.: Pessoal, a limpeza de filas está atrasada. Vamos priorizar esta semana."></textarea></label>
        <p class="dica">Cada pessoa recebe o aviso e toca em <b>Ciente</b>. Você acompanha quem já leu no Extrato.</p>
        <button class="btn primario" type="submit">${ic('enviar')} Enviar</button>
      </form>`;
    if ($('#bcTroca')) $('#bcTroca').addEventListener('click', () => { est.tipo = null; desenharNovo(); });
    ligarListaPessoas($('#bcEqPara'));
    $('#bcForm').addEventListener('submit', enviar);
  }

  async function enviar(e) {
    e.preventDefault();
    const t = est.tipo;
    const bruto = $('#bcNum').value.trim();
    const numero = bruto ? normNum(bruto) : null;
    if (bruto && !numero) { UI.toast('Número de processo incompleto. Confira os 20 dígitos.', 'erro'); $('#bcNum').focus(); return; }
    const msg = t === 'mensagem' || t === 'equipe';
    if (!msg && !numero) { UI.toast('Digite o número do processo.', 'erro'); return; }
    const obs = ($('#bcObs').value || '').trim();
    if (msg && !obs) { UI.toast('Escreva a mensagem.', 'erro'); return; }
    const p = { tipo: t === 'equipe' ? 'mensagem' : t, numero, observacao: obs || null };
    if (t === 'equipe') {
      const ids = lerPessoas($('#bcEqPara'));
      if (!ids) { UI.toast('Marque para quem é a mensagem (ou "Toda a equipe").', 'erro'); return; }
      Object.assign(p, { assunto: 'Mensagem', destino: 'Equipe', destinatarios: ids });
    } else if (t === 'mensagem') Object.assign(p, { assunto: 'Mensagem', destino: 'Magistrado', destinatarios: [$('#bcJuiz').value] });
    else {
      const quem = valorChip('quem');
      Object.assign(p, {
        assunto: valorChip('assunto'), solicitante_tipo: quem,
        solicitante_nome: $('#bcNome').value.trim() || null,
        solicitante_oab: quem === 'Advogado(a)' ? ($('#bcOab').value.trim() || null) : null
      });
      if (t === 'magistrado') Object.assign(p, { destino: 'Magistrado', destinatarios: [$('#bcJuiz').value] });
      else {
        if (!est.info || est.info.numero !== numero) est.info = await buscarProcesso(numero);
        const ids = lerPessoas($('#bcPara'));
        if (!ids) { UI.toast('Marque quem deve receber (ou "Todo o setor").', 'erro'); return; }
        Object.assign(p, {
          destino: $('#bcDest').value, sequencial: est.info.sequencial, area: est.info.areas.join(', ') || null,
          destinatarios: ids
        });
      }
    }
    await UI.ocupado($('#bcForm .primario'), async () => {
      const id = await DB.criarPedido(p);
      DB.avisar('balcao_pedidos', id, 'novo');
      UI.toast('Pedido enviado.', 'ok');
      est.tipo = null; est.info = null; est.aba = 'extrato'; est.filtro = 'abertos'; est.escopo = 'meus';
      await C().carregar('balcao');
      history.replaceState(null, '', '#/balcao?aba=extrato');
      desenhar();
    });
  }

  // ---------------- Lista (Para mim / Extrato) ----------------
  function filtrar() {
    const ps = S().pedidos || [];
    if (est.aba === 'para') return ps.filter((r) => pendenteParaMim(r) || (r.id === est.foco && paraMim(r)));
    const b = (est.busca || '').replace(/\D/g, '');
    return ps.filter((r) => {
      if (est.escopo === 'meus' && !(r.autor_id === eu().id || paraMim(r) || r.respondido_por === eu().id)) return false;
      if (est.filtro === 'abertos' && !aberto(r)) return false;
      if (est.filtro === 'cumpridas' && aberto(r)) return false;
      if (b && !String(r.numero || '').replace(/\D/g, '').includes(b)) return false;
      return true;
    });
  }

  function desenharLista() {
    const corpo = $('#bcCorpo'); if (!corpo) return;
    const ext = est.aba === 'extrato';
    if (ext) marcarVisto();
    const lista = filtrar();
    corpo.innerHTML = `
      ${ext ? `<div class="bc-filtros">
        ${chipsFiltro('filtro', [['abertos', 'Pendentes'], ['cumpridas', 'Concluídos'], ['todos', 'Todos']], est.filtro)}
        ${ehChefe() ? chipsFiltro('escopo', [['meus', 'Meus'], ['todos', 'Da equipe toda']], est.escopo) : ''}
        <div class="linha"><input type="search" id="bcBusca" placeholder="Buscar pelo número do processo" value="${esc(est.busca)}">
        ${ehChefe() ? `<button class="btn mini" id="bcImp">${ic('imprimir')} Imprimir</button>` : ''}</div>
      </div>` : ''}
      <div id="bcLista">${lista.length ? lista.map(cartaoPedido).join('') : `<div class="vazio">${ic('check')}<p>${ext ? 'Nenhum pedido neste filtro.' : 'Nada pendente para você. 👍'}</p></div>`}</div>`;
    if (ext) {
      corpo.querySelectorAll('.bc-filtro').forEach((g) => g.addEventListener('click', (e) => {
        const b = e.target.closest('.chip'); if (!b) return; est[g.dataset.k] = b.dataset.v; desenharLista();
      }));
      $('#bcBusca').addEventListener('input', (e) => { est.busca = e.target.value; const pos = e.target.selectionStart; desenharLista(); const i = $('#bcBusca'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} });
      if ($('#bcImp')) $('#bcImp').addEventListener('click', imprimir);
    }
    $('#bcLista').addEventListener('click', acao);
    if (est.foco) {
      const el = document.querySelector(`.bc-ped[data-id="${est.foco}"]`);
      if (el) { el.classList.add('foco'); setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); }
    }
  }
  const chipsFiltro = (k, ops, atual) => `<div class="bc-filtro bc-chips" data-k="${k}">${ops.map(([v, t]) => `<button type="button" class="chip bc-chip${v === atual ? ' on' : ''}" data-v="${v}">${t}</button>`).join('')}</div>`;

  function paraQuem(r) {
    if (r.destino === 'Equipe') return (r.destinatarios || []).length ? r.destinatarios.map(nome).join(', ') : 'Toda a equipe';
    if (r.destino === 'Magistrado') return (r.destinatarios || []).map(nome).join(', ');
    return (r.destinatarios || []).length ? r.destinatarios.map(nome).join(', ') + ' · ' + r.destino : 'Todo o ' + r.destino;
  }
  const hora = (iso) => { const d = new Date(iso); return (d.toDateString() === new Date().toDateString() ? 'hoje ' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ') + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const cargoDe = (id) => { const u = S().usuarios.find((x) => x.id === id); return u && u.cargo ? ' (' + u.cargo + ')' : ''; };

  function cartaoPedido(r) {
    const [, cls] = ST[r.status];
    const souAutor = r.autor_id === eu().id;
    const pode = podeResponder(r);
    const solic = r.solicitante_tipo ? `${r.solicitante_tipo === 'Outro' ? '' : r.solicitante_tipo + ' '}${r.solicitante_nome || ''}${r.solicitante_oab ? ' · OAB ' + r.solicitante_oab : ''}`.trim() : '';
    let botoes = '';
    if (pode && r.destino === 'Equipe') {
      botoes = `<div class="bc-rapidas"><button class="btn mini ok" data-bac="ciente">👍 Ciente</button></div>`;
    } else if (pode) {
      if (r.tipo === 'magistrado') {
        const rs = [...RESP_JUIZ, ...(r.solicitante_tipo === 'Parte sem advogado' ? [RESP_PARTE] : [])];
        botoes = `<div class="bc-rapidas">${rs.map((x) => `<button class="btn mini bc-rap" data-bac="resp" data-s="${x.s}" data-t="${esc(x.t)}">${x.ic} ${esc(x.t)}</button>`).join('')}</div>`;
      } else if (r.tipo === 'mensagem') {
        botoes = `<div class="bc-rapidas">${RESP_MSG.map((x) => `<button class="btn mini bc-rap" data-bac="resp" data-s="${x.s}" data-t="${esc(x.t)}">${x.ic} ${esc(x.t)}</button>`).join('')}</div>`;
      }
      botoes += `<div class="bc-escrever"><input class="bc-resp" maxlength="600" placeholder="${r.tipo === 'diligencia' ? 'Resposta (opcional). Ex.: mandado expedido' : 'Ou escreva outra resposta'}">
        ${r.tipo === 'diligencia'
          ? `${r.status === 'pendente' ? '<button class="btn mini" data-bac="resp" data-s="andamento">Em andamento</button>' : ''}<button class="btn mini ok" data-bac="resp" data-s="cumprida">${ic('check')} Cumprida</button>`
          : '<button class="btn mini ok" data-bac="escrita">Enviar</button>'}</div>`;
    }
    if (souAutor && aberto(r)) botoes += `<div class="proc-acoes"><button class="btn mini perigo" data-bac="cancelar">Cancelar pedido</button></div>`;
    if (souAutor && r.tipo === 'magistrado' && r.status === 'andamento' && !pode) botoes = `<p class="dica">Aguardando o(a) magistrado(a) liberar.</p>` + botoes;
    const cientes = r.destino === 'Equipe' ? (r.historico || []).filter((h) => h.status === 'ciente').map((h) => nome(h.por)) : null;
    const hist = r.destino === 'Equipe' ? '' : (r.historico || []).map((h) => `<li><span>${hora(h.em)}</span> <b>${esc(nome(h.por))}</b>: ${esc(h.texto || rotSt({ ...r, status: h.status }))}</li>`).join('');
    return `
      <div class="cartao bc-ped st-${cls}" data-id="${r.id}">
        <div class="bc-topo"><span class="badge bc-t-${r.destino === 'Equipe' ? 'equipe' : r.tipo}">${tipoTxt(r)}</span><span class="selo bc-st ${cls}">${rotSt(r)}</span></div>
        ${r.numero ? `<div class="bc-num"><code class="proc-num">${esc(r.numero)}</code><button class="btn mini" data-bac="copiar" title="Copiar número">${ic('copiar')}</button></div>` : ''}
        <div class="bc-assunto"><b>${esc(r.assunto)}</b>${r.sequencial != null ? ` <span class="badge">Seq. ${r.sequencial}</span>` : ''}${r.area ? ` <span class="badge fora">${esc(r.area)}</span>` : ''}</div>
        ${solic ? `<div class="proc-meta">${ic('pessoa')} ${esc(solic)}</div>` : ''}
        ${r.observacao ? `<p class="cmd-texto">${esc(r.observacao)}</p>` : ''}
        <div class="proc-meta">Para: <b>${esc(paraQuem(r))}</b></div>
        <div class="proc-meta">Registrado por ${esc(nome(r.autor_id))}${esc(cargoDe(r.autor_id))} · ${hora(r.criado_em)}</div>
        ${hist ? `<ul class="bc-hist">${hist}</ul>` : ''}
        ${cientes ? `<div class="bc-hist bc-ciente">👍 Ciente: ${cientes.length ? esc(cientes.join(', ')) : 'ninguém ainda'}${(r.destinatarios || []).length ? ` <b>(${cientes.length} de ${r.destinatarios.length})</b>` : ''}</div>` : ''}
        ${botoes}
      </div>`;
  }

  async function acao(e) {
    const b = e.target.closest('[data-bac]'); if (!b) return;
    const box = b.closest('.bc-ped'); const id = Number(box.dataset.id);
    const r = (S().pedidos || []).find((x) => x.id === id); if (!r) return;
    const ac = b.dataset.bac;
    if (ac === 'copiar') return UI.copiar(r.numero, 'Número copiado.');
    let status, texto = null;
    if (ac === 'cancelar') { if (!C().confirmar('Cancelar este pedido?')) return; status = 'cancelada'; }
    else if (ac === 'ciente') { status = 'cumprida'; texto = 'Ciente'; }
    else if (ac === 'resp') { status = b.dataset.s; texto = b.dataset.t || ($('.bc-resp', box) || {}).value || null; }
    else if (ac === 'escrita') {
      texto = ($('.bc-resp', box) || {}).value || '';
      if (!texto.trim()) { UI.toast('Escreva a resposta.', 'erro'); $('.bc-resp', box).focus(); return; }
      status = r.tipo === 'mensagem' ? 'cumprida' : 'andamento';
    } else return;
    await UI.ocupado(b, async () => {
      await DB.responderPedido(id, status, texto);
      DB.avisar('balcao_pedidos', id, 'resposta');
      UI.toast(status === 'cancelada' ? 'Pedido cancelado.' : ac === 'ciente' ? 'Marcado como ciente.' : 'Resposta enviada.', 'ok');
      await C().carregar('balcao');
      desenharLista();
      const abas = $('#bcAbas'); if (abas) { const n = contar(); const ab = abas.querySelector('[data-v="para"]'); if (ab) ab.innerHTML = 'Para mim' + (n.paraMim ? ` <span class="bc-n">${n.paraMim}</span>` : ''); }
    });
  }

  function imprimir() {
    const lista = filtrar();
    if (!lista.length) { UI.toast('Nada para imprimir neste filtro.', 'erro'); return; }
    const linhas = lista.map((r) => [
      hora(r.criado_em), tipoTxt(r), r.numero || '—', r.assunto + (r.solicitante_nome ? ' — ' + r.solicitante_nome : ''),
      paraQuem(r), rotSt(r) + (r.resposta ? ': ' + r.resposta : ''), r.respondido_por ? nome(r.respondido_por) + ' · ' + hora(r.respondido_em) : '—'
    ]);
    Impressao.imprimir(Impressao.tabela({
      titulo: 'Extrato dos Pedidos do Balcão',
      sub: `${est.filtro === 'abertos' ? 'Pendentes' : est.filtro === 'cumpridas' ? 'Concluídos' : 'Todos'} · ${est.escopo === 'todos' ? 'equipe toda' : 'meus pedidos'} · ${lista.length} registro(s)`,
      colunas: ['Data', 'Tipo', 'Processo', 'Pedido', 'Para', 'Situação', 'Por / quando'], linhas, por: eu().nome
    }), { titulo: 'Extrato do Balcão', tipo: 'lista' });
  }

  // ---------------- Avisos no celular ----------------
  const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const suporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function deB64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); const b = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
  async function inscricaoAtual() {
    if (!suporta()) return null;
    const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return null;
    return reg.pushManager.getSubscription();
  }

  // compacto = só aparece se ainda não estiver ligado (telas de trabalho); completo = Minha conta
  async function cartaoAvisos(el, compacto) {
    if (!el || DB.modo === 'demo') return;
    let html = '';
    const fechou = (() => { try { return localStorage.getItem('mj_av_fechou') === '1'; } catch (_) { return false; } })();
    if (!suporta()) {
      if (compacto && fechou) return;
      html = ehIOS() && !instalado()
        ? `<b>Avisos no iPhone:</b> só funcionam com o MetaJus instalado na tela inicial. No Safari, toque em <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b>, abra pelo ícone e ative aqui.`
        : 'Este navegador não recebe avisos. Use o Chrome (ou o navegador da Samsung) no celular ou no computador.';
    } else if (Notification.permission === 'denied') {
      if (compacto && fechou) return;
      html = 'Os avisos foram <b>bloqueados</b> neste aparelho. Libere em Configurações → Notificações do navegador e volte aqui.';
    } else {
      const sub = await inscricaoAtual().catch(() => null);
      if (sub && Notification.permission === 'granted') {
        if (compacto) { el.innerHTML = ''; return; }
        html = `✅ <b>Avisos ligados neste aparelho.</b>${ehMag(eu()) ? ' O senhor só recebe o que for direcionado ao senhor.' : ''}
          <div class="linha"><button class="btn mini" id="avTeste">Testar</button><button class="btn mini perigo" id="avDesl">Desligar</button></div>`;
      } else {
        if (compacto && fechou) return;
        html = `${ic('sino')} <b>Receba um aviso no celular</b> quando chegar ${ehMag(eu()) ? 'pedido de atendimento ou mensagem para o senhor' : 'diligência para você ou resposta de um pedido seu'}.
          <div class="linha"><button class="btn mini ok" id="avLigar">Ativar avisos neste aparelho</button></div>`;
      }
    }
    el.innerHTML = `<div class="bc-av${compacto ? ' compacto' : ''}">${compacto ? '<button class="bc-av-x" title="Fechar" aria-label="Fechar">×</button>' : ''}<div>${html}</div></div>`;
    const x = el.querySelector('.bc-av-x'); if (x) x.addEventListener('click', () => { try { localStorage.setItem('mj_av_fechou', '1'); } catch (_) {} el.innerHTML = ''; });
    const lig = el.querySelector('#avLigar');
    if (lig) lig.addEventListener('click', () => UI.ocupado(lig, async () => { await ligar(); UI.toast('Avisos ligados neste aparelho.', 'ok'); cartaoAvisos(el, compacto); }));
    const t = el.querySelector('#avTeste');
    if (t) t.addEventListener('click', () => UI.ocupado(t, async () => { const r = await DB.avisoTeste(); UI.toast(r.enviados ? 'Aviso de teste enviado. Confira o celular.' : 'Não consegui enviar. Desligue e ative de novo.', r.enviados ? 'ok' : 'erro'); }));
    const d = el.querySelector('#avDesl');
    if (d) d.addEventListener('click', () => UI.ocupado(d, async () => { await desligar(); UI.toast('Avisos desligados neste aparelho.', 'ok'); cartaoAvisos(el, compacto); }));
  }

  async function ligar() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Para receber avisos, toque em "Permitir".');
    const chave = await DB.avisoChave();
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub) { try { await sub.unsubscribe(); } catch (_) {} }
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(chave) });
    const j = sub.toJSON();
    await DB.salvarInscricao({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho: navigator.userAgent.slice(0, 200) });
  }
  async function desligar() {
    const sub = await inscricaoAtual();
    if (!sub) return;
    try { await DB.removerInscricao(sub.endpoint); } catch (_) {}
    try { await sub.unsubscribe(); } catch (_) {}
  }

  window.Balcao = { tela, contar, cartaoAvisos, desligar, CARGOS, AREAS, MAG, CHEFE, ehMag, areasDoProcesso, destinatarios, paraMim };
})();
