// ============================================================
// MetaJus — Metas do CNJ: o que falta (cartão no Gabinete)
//  Mostra, de forma simples, cada meta do CNJ da vara: percentual,
//  se já foi batida e quantos julgamentos faltam. Tocando numa meta,
//  aparecem os processos que faltam, onde estão parados e quem é o
//  responsável, com o botão "Cobrar" (abre um comando já preenchido).
//  Os números vêm do painel "(PG) (2026) Metas CNJ" do SAJ Insights
//  (Relatório - Processos), enviados pela Administração (cartão 6).
//  As contas são as mesmas do painel (conferidas uma a uma).
// ============================================================
(function () {
  const { esc, $, $$ } = UI;
  const ic = UI.ic;
  const C = () => App.ctx;
  const S = () => App.ctx.S;

  // k = código guardado no banco (metas_cnj.meta). alvo = percentual exigido pelo CNJ.
  const METAS = [
    { k: 1, meta: 1, nome: 'Meta 1', titulo: 'Julgar mais processos do que os que entraram no ano', alvo: 1, semJ0: true, dMensal: true },
    { k: 2, meta: 2, nome: 'Meta 2', titulo: 'Julgar os processos antigos (distribuídos até 2022)', alvo: 0.8 },
    { k: 21, meta: 2, nome: 'Meta 2 · Juizado', titulo: 'Julgar os processos antigos do Juizado (até 2023)', alvo: 0.95 },
    { k: 22, meta: 2, nome: 'Meta 2 · Mais antigos', titulo: 'Julgar os processos mais antigos (até 2011)', alvo: 1, semJ0: true, semDess: true },
    { k: 4, meta: 4, nome: 'Meta 4', titulo: 'Improbidade administrativa', alvo: 0.85 },
    { k: 6, meta: 6, nome: 'Meta 6', titulo: 'Ações ambientais', alvo: 0.5, semJ0: true },
    { k: 8, meta: 8, nome: 'Meta 8', titulo: 'Violência doméstica', alvo: 0.9 },
    { k: 10, meta: 10, nome: 'Meta 10', titulo: 'Infância e Juventude', alvo: 0.9 }
  ];
  const porK = (k) => METAS.find((m) => m.k === k);

  // Qual meta é uma planilha (a Meta 2 tem 3 versões; a Meta 4 de crimes contra a administração não é acompanhada)
  function variante(r) {
    const cods = new Set([...Object.keys(r.unicas || {}), ...Object.values(r.mensais || {}).flatMap((o) => Object.keys(o))]);
    const tem = (re) => [...cods].some((c) => re.test(c));
    if (r.meta === 2) {
      if (tem(/^P2\.(9|1[0-6]|27)$/)) return 21;
      if (tem(/^P2\.(1[7-9]|2[0-4]|28)$/)) return 22;
      return 2;
    }
    if (r.meta === 4) return tem(/^P4\.(9|20)$/) ? 4 : null;
    if (r.meta === 8) return tem(/^P8\.(1|2|5|6|17|19)$/) ? 8 : null;
    return porK(r.meta) && r.meta !== 2 ? r.meta : null;
  }

  // Mesmas contas do painel do SAJ/CNJ
  function calc(cfg, snap) {
    if (!snap) return null;
    const r = snap.resumo || {}, u = r.unicas || {}, mens = r.mensais || {}, N = r.nomes || {};
    const ano = (snap.referencia || '').slice(0, 4);
    const meses = Object.keys(mens).filter((m) => !ano || m.startsWith(ano));
    const cod = (re, exc) => Object.keys(N).find((c) => re.test(N[c]) && !(exc && exc.test(N[c])));
    const cnt = (c) => (c ? u[c] || 0 : 0);
    const soma = (c) => (c ? meses.reduce((a, m) => a + ((mens[m] || {})[c] || 0), 0) : 0);
    const D = cfg.dMensal ? soma(cod(/casos novos/i)) : cnt(cod(/distribu/i));
    const J0 = cfg.semJ0 ? 0 : cnt(cod(/julgados at/i));
    const Ja = soma(cod(/julgados/i, /at[ée]|n[ãa]o julgados|saldo/i));
    const sus = soma(cod(/suspens/i, /dessobrest/i)), des = cfg.semDess ? 0 : soma(cod(/dessobrest/i)), sai = soma(cod(/sa[ií]dos/i));
    const universo = Math.max(0, D + J0 + des - sus - sai), julgados = J0 + Ja;
    const precisa = Math.ceil(universo * cfg.alvo - 1e-9);
    return {
      universo, julgados, precisa, faltam: Math.max(0, precisa - julgados),
      pct: universo ? julgados / (universo * cfg.alvo) * 100 : null,
      pendentes: snap.pendentes || [], referencia: snap.referencia, criado_em: snap.criado_em
    };
  }

  const fmtPct = (p) => p == null ? '—' : (Math.round(p * 100) / 100).toFixed(2).replace('.', ',') + '%';
  const est = { aberta: null, limite: {} };

  async function carregar() {
    const reg = {};
    await Promise.all(METAS.map(async (m) => { try { reg[m.k] = await DB.ultimaMetaCNJ(m.k); } catch (_) { reg[m.k] = null; } }));
    S().metasCnj = reg;
    return reg;
  }

  // Cartão principal (vai dentro do Gabinete)
  async function cartao(el) {
    if (!el) return;
    el.innerHTML = '';
    const reg = await carregar().catch(() => ({}));
    const linhas = METAS.map((m) => ({ m, c: calc(m, reg[m.k]) })).filter((x) => x.c && x.c.universo);
    if (!linhas.length) return;
    const ref = linhas.map((x) => x.c.criado_em).filter(Boolean).sort().pop();
    el.innerHTML = `
      <div class="cartao metas-cnj">
        <div class="cartao-cab"><h3>${ic('alvo')} Metas do CNJ: o que falta</h3>${ref ? `<span class="selo">SAJ de ${esc(UI.dataHora(ref).split(' ')[0])}</span>` : ''}</div>
        <p class="dica">Toque numa meta para ver os processos que faltam, onde cada um está e quem é o responsável.</p>
        <div class="mc-lista">${linhas.map(({ m, c }) => linhaMeta(m, c)).join('')}</div>
      </div>`;
    el.querySelector('.mc-lista').addEventListener('click', (e) => acao(e, el));
    if (est.aberta) abrir(est.aberta, el);
  }

  function linhaMeta(m, c) {
    const ok = c.faltam === 0;
    const largura = Math.max(3, Math.min(100, c.pct || 0));
    return `
      <div class="mc-item${ok ? ' ok' : ''}" data-k="${m.k}">
        <button class="mc-meta" data-mc="abrir" data-k="${m.k}" aria-expanded="false">
          <span class="mc-sinal">${ok ? '✅' : '⏳'}</span>
          <span class="mc-txt"><b>${esc(m.nome)}</b><small>${esc(m.titulo)}</small></span>
          <span class="mc-num"><b>${fmtPct(c.pct)}</b><small>${ok ? 'batida' : 'faltam ' + c.faltam}</small></span>
        </button>
        <div class="mc-barra"><span style="width:${largura}%"></span></div>
        <div class="mc-detalhe" hidden></div>
      </div>`;
  }

  async function acao(e, el) {
    const b = e.target.closest('[data-mc]'); if (!b) return;
    const k = Number(b.dataset.k);
    if (b.dataset.mc === 'abrir') {
      est.aberta = est.aberta === k ? null : k;
      $$('.mc-item', el).forEach((x) => { const on = Number(x.dataset.k) === est.aberta; x.classList.toggle('aberta', on); $('.mc-detalhe', x).hidden = !on; $('.mc-meta', x).setAttribute('aria-expanded', on); });
      if (est.aberta) abrir(k, el);
      return;
    }
    if (b.dataset.mc === 'mais') { est.limite[k] = (est.limite[k] || 40) + 60; abrir(k, el); return; }
    if (b.dataset.mc === 'copiar') { UI.copiar(b.dataset.n, 'Número copiado.'); return; }
    if (b.dataset.mc === 'cobrar') cobrar(b.dataset.n, k, b.dataset.dest, b.dataset.para);
  }

  // Lista dos processos que faltam, com onde estão
  async function abrir(k, el) {
    const item = el.querySelector(`.mc-item[data-k="${k}"]`); if (!item) return;
    item.classList.add('aberta'); $('.mc-meta', item).setAttribute('aria-expanded', 'true');
    const det = $('.mc-detalhe', item); det.hidden = false;
    const m = porK(k), c = calc(m, S().metasCnj[k]);
    const explica = c.faltam === 0
      ? `<p class="mc-ok">✅ Meta batida: o alvo era julgar <b>${c.precisa}</b> e a vara já julgou <b>${c.julgados}</b>.</p>`
      : `<p class="mc-falta">Para bater a meta é preciso julgar <b>${c.precisa}</b>. Já foram julgados <b>${c.julgados}</b>. <span>Faltam <b>${c.faltam}</b> julgamento(s).</span></p>`;
    if (!c.pendentes.length) {
      det.innerHTML = explica + (m.k === 1
        ? '<p class="dica">A Meta 1 conta todos os julgamentos do ano. Para avançar, priorize as sentenças dos processos conclusos (lista abaixo, em <b>Conclusos no Gabinete</b>).</p>'
        : '<p class="dica">Nenhum processo pendente nesta meta.</p>');
      return;
    }
    det.innerHTML = explica + '<p class="dica">Procurando onde cada processo está…</p>';
    const grupos = await localizar(c.pendentes);
    const lim = est.limite[k] || 40;
    const pode = !!document.getElementById('fCmd');
    const bloco = (titulo, dica, lista, dest) => lista.length ? `
      <div class="mc-grupo"><div class="rotulo">${titulo} <b>(${lista.length})</b></div>${dica ? `<p class="dica">${dica}</p>` : ''}
        ${lista.slice(0, lim).map((x) => `
          <div class="mc-proc">
            <div class="mc-proc-num"><code>${esc(x.numero)}</code>
              <button class="btn mini" data-mc="copiar" data-n="${esc(x.numero)}" title="Copiar número">${ic('copiar')}</button></div>
            <div class="mc-onde">${esc(x.onde)}${x.resp ? ` · <b>${esc(x.resp)}</b>` : ''}${x.dias ? ` · parado ${esc(x.dias)}` : ''}</div>
            ${pode ? `<button class="btn mini mc-cobrar" data-mc="cobrar" data-k="${k}" data-n="${esc(x.numero)}" data-dest="${dest}" data-para="${esc(x.respId || '')}">${ic('enviar')} Cobrar</button>` : ''}
          </div>`).join('')}
        ${lista.length > lim ? `<button class="btn mini secundario" data-mc="mais" data-k="${k}">Mostrar mais ${lista.length - lim}</button>` : ''}
      </div>` : '';
    det.innerHTML = explica +
      bloco('No Gabinete (concluso)', 'Precisa de sentença ou decisão.', grupos.gabinete, 'Gabinete') +
      bloco('No Cartório', 'Precisa ser impulsionado e chegar concluso para sentença.', grupos.cartorio, 'Cartório') +
      bloco('Sem localização nas planilhas do app', 'Confira no SAJ.', grupos.outros, 'Cartório') +
      (pode ? '<p class="dica">"Cobrar" abre um comando já preenchido no fim desta tela. É só conferir e tocar em <b>Registrar comando</b>: a pessoa recebe o aviso no celular.</p>' : '');
  }

  async function localizar(pend) {
    const nums = pend.map((p) => p.numero);
    if (!S().processos || !S().processos.length) { try { await C().carregar('processos'); } catch (_) {} }
    if (!S().usuarios || !S().usuarios.length) { try { await C().carregar('usuarios'); } catch (_) {} }
    const porBase = new Map();
    for (const p of S().processos || []) { const b = p.numero.slice(0, 25); const a = porBase.get(b); if (!a || p.faixa > a.faixa) porBase.set(b, p); }
    let filas = [];
    try { filas = await DB.filasDosNumeros(nums); } catch (_) {}
    const fm = new Map(); for (const f of filas) (fm.get(f.numero) || fm.set(f.numero, []).get(f.numero)).push(f);
    const equipe = (S().usuarios || []).filter((u) => u.status === 'aprovado' && u.cargo !== 'Magistrado(a)');
    const g = { gabinete: [], cartorio: [], outros: [] };
    for (const x of pend) {
      const p = porBase.get(x.numero.slice(0, 25));
      const fs = fm.get(x.numero) || [];
      const nomesFila = [...new Set([...(p && p.fila ? [p.fila] : []), ...fs.map((f) => f.fila)])];
      const filaConcl = nomesFila.find((f) => /concluso/i.test(f));
      const seq = p && p.sequencial != null ? p.sequencial : null;
      const dias = p && p.faixa ? '+' + p.faixa + ' dias' : '';
      const limpa = (f) => String(f || '').replace(/^\s*\d+\s*-\s*/, '');
      if (filaConcl || (p && p.local === 'Gabinete')) {
        let resp = '', respId = '';
        if (window.Balcao) {
          const f0 = fs.find((f) => f.classe || f.fluxo) || {};
          const d = Balcao.destinatarios('Gabinete', seq, Balcao.areasDoProcesso(f0.fluxo || (p && p.fluxo), f0.classe, f0.assunto));
          if (d.ids.length) { resp = d.ids.map((id) => (equipe.find((u) => u.id === id) || {}).nome).filter(Boolean).join(', '); respId = d.ids.length === 1 ? d.ids[0] : ''; }
        }
        g.gabinete.push({ numero: x.numero, onde: limpa(filaConcl || (p && p.fila)) || 'Concluso', resp, respId, dias });
      } else if (p || fs.length) {
        const donos = seq != null ? equipe.filter((u) => ['Cartório', 'Híbrido'].includes(u.setor) && (u.sequenciais || []).includes(seq)) : [];
        g.cartorio.push({ numero: x.numero, onde: (seq != null ? 'Seq. ' + seq + ' · ' : '') + (limpa(p ? p.fila : nomesFila[0]) || 'Cartório'),
          resp: donos.map((u) => u.nome.split(' ')[0]).join(', '), respId: donos.length === 1 ? donos[0].id : '', dias });
      } else g.outros.push({ numero: x.numero, onde: (x.classe || 'Processo') + (x.ano ? ' · distribuído em ' + x.ano : ''), dias: '' });
    }
    const ordem = (a, b) => String(a.numero).slice(11, 15).localeCompare(String(b.numero).slice(11, 15));
    g.gabinete.sort(ordem); g.cartorio.sort(ordem); g.outros.sort(ordem);
    return g;
  }

  // Preenche o formulário de comando do Gabinete
  function cobrar(numero, k, dest, para) {
    const f = document.getElementById('fCmd'); if (!f) return;
    const m = porK(k), c = calc(m, S().metasCnj[k]);
    $('#gNum').value = numero;
    if ($('#gDest')) $('#gDest').value = dest === 'Gabinete' ? 'Gabinete' : 'Cartório';
    const urg = $('#gUrg'); if (urg && [...urg.options].some((o) => o.value === 'Urgente')) urg.value = 'Urgente';
    const pp = $('#gPara'); if (pp) pp.value = para && [...pp.options].some((o) => o.value === para) ? para : '';
    $('#gTexto').value = `${m.nome} do CNJ (${m.titulo.toLowerCase()}): priorizar este processo. ` +
      (dest === 'Gabinete' ? 'Está concluso: minutar a sentença/decisão.' : 'Impulsionar e fazer concluso para sentença.') +
      (c && c.faltam ? ` Faltam ${c.faltam} julgamento(s) para bater a meta até 31/12.` : '');
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => $('#gTexto').focus(), 400);
    UI.toast('Comando preenchido. Confira e toque em "Registrar comando".', 'ok');
  }

  // ---------- Administração: prévia e gravação de várias metas de uma vez ----------
  async function previa(arqs, alvo, depois) {
    const porVar = new Map(), lidos = [], ignorados = [];
    for (const f of arqs) {
      const r = await Parser.lerMetaCNJ(f);
      const k = variante(r);
      if (!k) { ignorados.push(f.name); continue; }
      if (!porVar.has(k)) {
        const ant = (k === 2 ? S().meta2 : null) || (await DB.ultimaMetaCNJ(k).catch(() => null)) || { resumo: {}, pendentes: [] };
        porVar.set(k, { meta: k, referencia: ant.referencia || null, pendentes: ant.pendentes || [],
          resumo: { unicas: { ...((ant.resumo || {}).unicas || {}) }, mensais: { ...((ant.resumo || {}).mensais || {}) }, nomes: { ...((ant.resumo || {}).nomes || {}) } } });
      }
      const reg = porVar.get(k);
      if (Object.keys(r.unicas).length) reg.resumo.unicas = r.unicas;
      Object.assign(reg.resumo.mensais, r.mensais); Object.assign(reg.resumo.nomes, r.nomes);
      if (r.pendentes && (!reg.referencia || r.referencia >= reg.referencia)) { reg.pendentes = r.pendentes; reg.referencia = r.referencia; }
      else if (!reg.referencia) reg.referencia = r.referencia;
      lidos.push(`${esc(f.name)} → ${esc(porK(k).nome)} (${r.tipo === 'unicas' ? 'Perguntas Únicas' : 'Perguntas Mensais'})`);
    }
    if (!porVar.size) throw new Error('Nenhuma planilha de meta reconhecida. Exporte do painel "(PG) Metas CNJ", página "Relatório - Processos".');
    const regs = [...porVar.values()];
    alvo.innerHTML = `
      <div class="previa">
        <div>${lidos.join('<br>')}</div>
        ${ignorados.length ? `<div class="dica">Ignorado(s): ${ignorados.map(esc).join(', ')}</div>` : ''}
        ${regs.map((reg) => { const m = porK(reg.meta), c = calc(m, reg); return `<div><b>${esc(m.nome)}</b>: ${fmtPct(c.pct)} · ${c.faltam ? 'faltam ' + c.faltam : 'batida'} · ${reg.pendentes.length} pendente(s)</div>`; }).join('')}
        <button class="btn primario">${ic('check')} Gravar ${regs.length > 1 ? regs.length + ' metas' : 'meta'}</button>
      </div>`;
    $('.btn.primario', alvo).addEventListener('click', (ev) => UI.ocupado(ev.currentTarget, async () => {
      for (const reg of regs) await DB.salvarMetaCNJ(reg);
      UI.toast(regs.length > 1 ? 'Metas atualizadas.' : 'Meta atualizada.', 'ok'); depois();
    }));
  }

  window.MetasCNJ = { cartao, previa, calc, variante, METAS };
})();
