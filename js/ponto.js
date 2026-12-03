// ============================================================
// MetaJus — Ponto (chegada e saída) · controle interno
//  #/ponto          Terminal de Ponto (PC do fórum autorizado; funciona sem login)
//  #/ponto-extrato  Extrato (só administrador e quem ele marcar, ex.: chefe de secretaria)
//  Administração    Autorizar este PC, quem bate ponto, quem vê extratos, zerar PIN
//  Minha conta      Criar/trocar o PIN de 4 números
// A marcação só é aceita com a chave secreta do PC autorizado; a hora é a do banco.
// ============================================================
(function () {
  const { esc, $, $$ } = UI;
  const ic = UI.ic;
  const CHAVE = 'metajus_terminal_ponto';

  const lerTerminal = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (_) { return null; } };
  const gravarTerminal = (t) => { try { localStorage.setItem(CHAVE, JSON.stringify(t)); return true; } catch (_) { return false; } };
  const apagarTerminal = () => { try { localStorage.removeItem(CHAVE); } catch (_) {} };

  const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Maceio' });
  const dia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Maceio' });
  const diaISO = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Maceio' }); // AAAA-MM-DD
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // ======================= TERMINAL =======================
  async function telaTerminal() {
    UI.semTopo();
    const t = lerTerminal();
    if (!t) {
      UI.render(`<section class="ponto-terminal">
        <div class="ponto-cab">${ic('relogio')}<h2>Ponto · MetaJus</h2></div>
        <div class="cartao centro"><h3>Este aparelho não está autorizado</h3>
          <p>O ponto só pode ser registrado no computador do fórum autorizado pelo administrador.</p>
          <a class="btn secundario" href="#/">Voltar ao app</a></div></section>`);
      return;
    }
    let pessoas = [];
    UI.render('<div class="carregando">Carregando o ponto…</div>');
    try { pessoas = await DB.pontoParticipantes(t.id, t.segredo); }
    catch (e) {
      UI.render(`<section class="ponto-terminal"><div class="ponto-cab">${ic('relogio')}<h2>Ponto · MetaJus</h2></div>
        <div class="cartao centro"><h3>Não foi possível abrir o ponto</h3><p>${esc(e.message)}</p>
        <button class="btn secundario" onclick="location.reload()">Tentar de novo</button></div></section>`);
      return;
    }
    let escolhido = null, pin = '', tipo = null;

    UI.render(`<section class="ponto-terminal">
      <div class="ponto-cab">${ic('relogio')}<div><h2>Ponto · MetaJus</h2><small>${esc(t.nome || 'Terminal de Ponto')}</small></div>
        <div class="ponto-relogio"><b id="pRel">--:--</b><small id="pDia"></small></div></div>
      <div id="pPasso"></div>
      <p class="dica centro">A hora registrada é a do servidor do banco de dados. Controle interno da equipe.</p>
    </section>`);
    const tick = () => {
      const r = $('#pRel'); if (!r) { clearInterval(rel); return; }
      const d = new Date();
      r.textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      $('#pDia').textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
    };
    const rel = setInterval(tick, 1000); tick();

    let voltarEm = null;
    const agendarVolta = (ms) => { clearTimeout(voltarEm); voltarEm = setTimeout(() => passoNome(), ms); };

    function passoNome() {
      clearTimeout(voltarEm);
      escolhido = null; pin = ''; tipo = null;
      const el = $('#pPasso'); if (!el) return;
      el.innerHTML = `<div class="cartao">
          <h3 class="centro">1. Toque no seu nome</h3>
          ${pessoas.length > 8 ? '<input type="search" id="pBusca" placeholder="Digite parte do nome…" autocomplete="off">' : ''}
          <div class="ponto-nomes" id="pNomes"></div>
          ${pessoas.length ? '' : '<p class="dica centro">Ninguém foi incluído no ponto ainda. O administrador inclui em Administração → Ponto.</p>'}
        </div>`;
      const desenhar = (f) => {
        $('#pNomes').innerHTML = pessoas.filter((p) => !f || semAcento(p.nome).includes(semAcento(f)))
          .map((p) => `<button type="button" class="ponto-nome" data-id="${p.id}">${esc(p.nome)}</button>`).join('');
      };
      desenhar('');
      if ($('#pBusca')) $('#pBusca').addEventListener('input', (e) => desenhar(e.target.value));
      $('#pNomes').addEventListener('click', (e) => {
        const b = e.target.closest('.ponto-nome'); if (!b) return;
        escolhido = pessoas.find((p) => p.id === b.dataset.id);
        if (!escolhido.tem_pin) {
          $('#pPasso').innerHTML = `<div class="cartao centro"><h3>${esc(escolhido.nome)}</h3>
            <p>Você ainda não criou seu <b>PIN do ponto</b>.</p><p>Abra o MetaJus no seu celular, vá em <b>Minha conta</b> e crie o PIN de 4 números.</p>
            <button class="btn secundario" id="pVoltar">Voltar</button></div>`;
          $('#pVoltar').addEventListener('click', passoNome); agendarVolta(15000);
          return;
        }
        passoPin();
      });
    }

    function passoPin() {
      agendarVolta(60000);
      const el = $('#pPasso');
      el.innerHTML = `<div class="cartao centro">
          <h3>${esc(escolhido.nome)}</h3>
          <p>2. Digite seu PIN</p>
          <div class="ponto-pin" id="pPin"><span></span><span></span><span></span><span></span></div>
          <div class="ponto-teclado" id="pTec">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}
            <button type="button" data-n="apagar" aria-label="Apagar">&#9003;</button><button type="button" data-n="0">0</button><button type="button" data-n="voltar">Voltar</button>
          </div>
          <p class="ponto-erro" id="pErro"></p>
        </div>`;
      const mostrar = () => $$('#pPin span').forEach((s, i) => s.classList.toggle('on', i < pin.length));
      const tecla = (n) => {
        if (n === 'voltar') return passoNome();
        if (n === 'apagar') { pin = pin.slice(0, -1); mostrar(); return; }
        if (pin.length >= 4) return;
        pin += n; mostrar();
        if (pin.length === 4) passoTipo();
      };
      $('#pTec').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) tecla(b.dataset.n); });
      document.onkeydown = (e) => {
        if (!$('#pTec')) { document.onkeydown = null; return; }
        if (/^[0-9]$/.test(e.key)) tecla(e.key);
        else if (e.key === 'Backspace') tecla('apagar');
        else if (e.key === 'Escape') tecla('voltar');
      };
    }

    async function passoTipo() {
      document.onkeydown = null;
      agendarVolta(60000);
      let sugestao = 'entrada';
      try { const ult = await DB.pontoUltimaHoje(t.id, t.segredo, escolhido.id); if (ult === 'entrada') sugestao = 'saida'; } catch (_) {}
      const el = $('#pPasso'); if (!el) return;
      el.innerHTML = `<div class="cartao centro">
          <h3>${esc(escolhido.nome)}</h3>
          <p>3. Toque em Entrada ou Saída</p>
          <div class="ponto-tipos">
            <button type="button" class="ponto-tipo entrada${sugestao === 'entrada' ? ' sugerido' : ''}" data-t="entrada"><b>Entrada</b><small>Chegada</small></button>
            <button type="button" class="ponto-tipo saida${sugestao === 'saida' ? ' sugerido' : ''}" data-t="saida"><b>Saída</b><small>Ida embora</small></button>
          </div>
          <button class="btn secundario" id="pCancelar">Cancelar</button>
          <p class="ponto-erro" id="pErro"></p>
        </div>`;
      $('#pCancelar').addEventListener('click', passoNome);
      $$('.ponto-tipo').forEach((b) => b.addEventListener('click', async () => {
        if (tipo) return;
        tipo = b.dataset.t;
        $$('.ponto-tipo').forEach((x) => { x.disabled = true; });
        try {
          const r = await DB.pontoBater(t.id, t.segredo, escolhido.id, pin, tipo);
          if (!r || !r.ok) {
            pin = ''; tipo = null;
            passoPin();
            $('#pErro').textContent = (r && r.erro) || 'PIN errado.';
            return;
          }
          el.innerHTML = `<div class="cartao centro ponto-ok ${r.tipo}">
              <div class="ponto-ok-ic">&#10003;</div>
              <h3>${r.tipo === 'entrada' ? 'Entrada' : 'Saída'} registrada</h3>
              <p class="ponto-ok-hora">${hora(r.quando)}</p>
              <p>${esc(r.nome)} · ${dia(r.quando)}</p>
              ${r.repetido ? '<p class="dica">Essa marcação já tinha sido feita agora há pouco; não foi repetida.</p>' : ''}
              <button class="btn primario" id="pPronto">Pronto</button>
            </div>`;
          $('#pPronto').addEventListener('click', passoNome);
          agendarVolta(6000);
        } catch (e) {
          tipo = null;
          $$('.ponto-tipo').forEach((x) => { x.disabled = false; });
          $('#pErro').textContent = e.message || String(e);
        }
      }));
    }

    passoNome();
  }

  // ======================= ADMINISTRAÇÃO =======================
  async function secaoAdmin(el, usuarios) {
    if (!el) return;
    el.innerHTML = '<div class="carregando">Carregando o ponto…</div>';
    let cfgs = [], terms = [];
    try { [cfgs, terms] = await Promise.all([DB.pontoListarConfig(), DB.pontoListarTerminais()]); }
    catch (e) {
      el.innerHTML = `<h3>${ic('relogio')} Ponto (chegada e saída)</h3>
        <p class="dica">O ponto ainda não está ativado no banco de dados (${esc(e.message)}).</p>`;
      return;
    }
    const mapa = new Map(cfgs.map((c) => [c.usuario_id, c]));
    const aqui = lerTerminal();
    const aquiOk = aqui && terms.some((x) => x.id === aqui.id && x.ativo);
    const equipe = usuarios.filter((u) => u.status === 'aprovado').sort((a, b) => a.nome.localeCompare(b.nome));
    const linkTerminal = location.origin + location.pathname + '#/ponto';

    el.innerHTML = `
      <div class="cartao-cab"><h3>${ic('relogio')} Ponto (chegada e saída)</h3><span class="selo">${cfgs.filter((c) => c.participa).length} no ponto</span></div>
      <p class="dica">Controle interno. O ponto só é aceito no computador autorizado; a hora é a do banco de dados. Extratos: só você e quem estiver marcado em "Vê extratos".</p>

      <div class="rotulo">Este computador</div>
      ${aquiOk
        ? `<p>&#10003; <b>Este computador é um Terminal de Ponto</b> (${esc(aqui.nome || '')}).</p>
           <div class="linha"><a class="btn primario" href="#/ponto">Abrir a tela do ponto</a></div>
           <p class="dica">Para deixar o ponto aberto para todos: toque em <b>Sair</b> da sua conta e depois abra <code>${esc(linkTerminal)}</code> (ou toque em "Abrir a tela do ponto" antes de sair). Salve esse endereço nos favoritos do navegador deste PC.</p>`
        : `<label>Nome deste computador<input id="ptNome" value="PC do Fórum" maxlength="60"></label>
           <button class="btn primario" id="ptAutorizar">${ic('cadeado')} Autorizar este computador como Terminal de Ponto</button>
           <p class="dica">Faça isso <b>no computador do fórum</b>, no navegador que ficará aberto para o ponto. No celular, não autorize.</p>`}

      ${terms.length ? `<div class="rotulo">Terminais autorizados</div>
        <div class="ponto-terms">${terms.map((x) => `<div class="ponto-term${x.ativo ? '' : ' inativo'}">
          <span><b>${esc(x.nome)}</b><small>${x.ativo ? 'ativo' : 'desativado'} · desde ${dia(x.criado_em)}${aqui && aqui.id === x.id ? ' · este computador' : ''}</small></span>
          ${x.ativo ? `<button class="btn mini perigo" data-desativar="${x.id}">Desativar</button>` : ''}</div>`).join('')}</div>` : ''}

      <div class="rotulo">Quem participa</div>
      <div class="ponto-cfg">
        <div class="ponto-cfg-cab"><span>Servidor</span><span>Bate ponto</span><span>Vê extratos</span><span></span></div>
        ${equipe.map((u) => { const c = mapa.get(u.id) || {};
          return `<div class="ponto-cfg-lin" data-u="${u.id}">
            <span>${esc(u.nome)}<small>${c.participa ? (c.tem_pin ? (c.bloqueado ? 'PIN bloqueado (15 min)' : 'PIN criado') : 'ainda sem PIN') : ''}</small></span>
            <label class="check"><input type="checkbox" data-c="participa"${c.participa ? ' checked' : ''}></label>
            <label class="check"><input type="checkbox" data-c="ver"${c.ver_extrato || u.role === 'admin' ? ' checked' : ''}${u.role === 'admin' ? ' disabled title="Administrador sempre vê"' : ''}></label>
            <span>${c.tem_pin ? `<button class="btn mini" data-zerar="${u.id}">Zerar PIN</button>` : ''}</span>
          </div>`; }).join('')}
      </div>
      <div class="linha"><a class="btn secundario" href="#/ponto-extrato">${ic('lista')} Ver extratos</a></div>`;

    if ($('#ptAutorizar', el)) $('#ptAutorizar', el).addEventListener('click', (e) => UI.ocupado(e.target, async () => {
      const nome = $('#ptNome', el).value.trim() || 'PC do Fórum';
      const r = await DB.pontoCriarTerminal(nome);
      if (!gravarTerminal({ id: r.id, segredo: r.segredo, nome })) throw new Error('Este navegador não deixou guardar a autorização.');
      UI.toast('Computador autorizado como Terminal de Ponto.', 'ok');
      secaoAdmin(el, usuarios);
    }));
    $$('[data-desativar]', el).forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Desativar este terminal? O ponto deixará de funcionar nele.')) return;
      UI.ocupado(b, async () => {
        await DB.pontoDesativarTerminal(b.dataset.desativar);
        if (aqui && aqui.id === b.dataset.desativar) apagarTerminal();
        UI.toast('Terminal desativado.', 'ok'); secaoAdmin(el, usuarios);
      });
    }));
    $$('.ponto-cfg-lin input', el).forEach((i) => i.addEventListener('change', async () => {
      const lin = i.closest('.ponto-cfg-lin');
      const participa = $('[data-c="participa"]', lin).checked;
      const ver = $('[data-c="ver"]', lin).checked && !$('[data-c="ver"]', lin).disabled;
      try { await DB.pontoSalvarConfig(lin.dataset.u, participa, ver); UI.toast('Salvo.', 'ok'); }
      catch (e) { UI.toast(e.message, 'erro'); i.checked = !i.checked; }
    }));
    $$('[data-zerar]', el).forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Zerar o PIN? A pessoa terá de criar outro em "Minha conta".')) return;
      UI.ocupado(b, async () => { await DB.pontoZerarPin(b.dataset.zerar); UI.toast('PIN zerado.', 'ok'); secaoAdmin(el, usuarios); });
    }));
  }

  // ======================= MINHA CONTA (PIN) =======================
  async function cartaoConta(el) {
    if (!el) return;
    let st = null;
    try { st = await DB.pontoMeuStatus(); } catch (_) { st = null; }
    if (!st || !st.participa) { el.remove(); return; }
    el.innerHTML = `<form class="cartao" id="fPin">
        <h3>${ic('relogio')} PIN do ponto</h3>
        <p class="dica">${st.tem_pin ? 'Você já tem um PIN. Para trocar, digite um novo.' : 'Crie um PIN de 4 números. Você vai usá-lo para bater o ponto no computador do fórum.'} Não use datas de aniversário nem 1234.</p>
        <label>Novo PIN (4 números)<input id="cPin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required type="password"></label>
        <label>Repita o PIN<input id="cPin2" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required type="password"></label>
        <button class="btn secundario" type="submit">${st.tem_pin ? 'Trocar PIN' : 'Criar PIN'}</button>
      </form>`;
    $('#fPin', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const a = $('#cPin', el).value, b = $('#cPin2', el).value;
      if (!/^[0-9]{4}$/.test(a)) return UI.toast('O PIN precisa ter 4 números.', 'erro');
      if (a !== b) return UI.toast('Os dois PINs estão diferentes.', 'erro');
      UI.ocupado($('#fPin button', el), async () => { await DB.pontoDefinirPin(a); UI.toast('PIN salvo.', 'ok'); cartaoConta(el); });
    });
  }

  // ======================= EXTRATO =======================
  const estadoExt = { mes: null, pessoa: '' };
  async function telaExtrato(ehAdmin) {
    UI.topo('Ponto · Extratos', 'Somente administrador e chefia', true);
    UI.render('<div class="carregando">Carregando…</div>');
    let st = null;
    try { st = await DB.pontoMeuStatus(); } catch (_) {}
    if (!ehAdmin && !(st && st.ver_extrato)) { UI.render('<div class="vazio">Somente o administrador e a chefia podem ver o ponto.</div>'); return; }
    const hoje = new Date();
    if (!estadoExt.mes) estadoExt.mes = hoje.getFullYear() + '-' + String(hoje.getMonth() + 1).padStart(2, '0');
    const [a, m] = estadoExt.mes.split('-').map(Number);
    const de = `${estadoExt.mes}-01`, ate = new Date(a, m, 0).toLocaleDateString('en-CA');
    let regs = [];
    try { regs = await DB.pontoExtrato(de, ate); }
    catch (e) { UI.render(`<div class="vazio">${esc(e.message)}</div>`); return; }

    // agrupa por pessoa e por dia
    const pessoas = new Map();
    for (const r of regs) {
      if (!pessoas.has(r.usuario_id)) pessoas.set(r.usuario_id, { nome: r.nome, dias: new Map() });
      const p = pessoas.get(r.usuario_id), d = diaISO(r.quando);
      if (!p.dias.has(d)) p.dias.set(d, []);
      p.dias.get(d).push(r);
    }
    const lista = [...pessoas.entries()].sort((x, y) => x[1].nome.localeCompare(y[1].nome));
    const sel = estadoExt.pessoa && pessoas.has(estadoExt.pessoa) ? estadoExt.pessoa : '';
    const mostrar = sel ? lista.filter(([id]) => id === sel) : lista;
    const nomeMes = new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

    const tabelaPessoa = ([id, p]) => {
      const dias = [...p.dias.entries()].sort((x, y) => x[0].localeCompare(y[0]));
      return `<div class="cartao ponto-ext">
        <div class="cartao-cab"><h3>${esc(p.nome)}</h3><span class="selo">${dias.length} dia(s)</span></div>
        <table class="tabela-ponto"><thead><tr><th>Dia</th><th>Entrada</th><th>Saída</th></tr></thead><tbody>
        ${dias.map(([d, rs]) => {
          const ent = rs.filter((r) => r.tipo === 'entrada').map((r) => hora(r.quando));
          const sai = rs.filter((r) => r.tipo === 'saida').map((r) => hora(r.quando));
          const [aa, mm, dd] = d.split('-');
          const sem = new Date(+aa, +mm - 1, +dd).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
          return `<tr><td>${dd}/${mm} <small>${sem}</small></td><td>${ent.join(', ') || '<span class="falta">—</span>'}</td><td>${sai.join(', ') || '<span class="falta">—</span>'}</td></tr>`;
        }).join('')}
        </tbody></table></div>`;
    };

    UI.render(`<section>
      <div class="cartao">
        <div class="linha">
          <label>Mês<input type="month" id="eMes" value="${estadoExt.mes}"></label>
          <label>Servidor<select id="ePessoa"><option value="">Todos</option>
            ${lista.map(([id, p]) => `<option value="${id}"${id === sel ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
        </div>
        <div class="linha"><button class="btn secundario" id="eImprimir">${ic('imprimir')} Imprimir extrato</button></div>
        <p class="dica">${regs.length} marcação(ões) em ${esc(nomeMes)}. Horário de Alagoas.</p>
      </div>
      ${mostrar.length ? mostrar.map(tabelaPessoa).join('') : '<div class="vazio">Nenhuma marcação neste mês.</div>'}
    </section>`);

    $('#eMes').addEventListener('change', (e) => { if (e.target.value) { estadoExt.mes = e.target.value; telaExtrato(ehAdmin); } });
    $('#ePessoa').addEventListener('change', (e) => { estadoExt.pessoa = e.target.value; telaExtrato(ehAdmin); });
    $('#eImprimir').addEventListener('click', () => {
      if (!mostrar.length) return UI.toast('Nada para imprimir.', 'erro');
      const html = mostrar.map(([id, p]) => {
        const dias = [...p.dias.entries()].sort((x, y) => x[0].localeCompare(y[0]));
        return Impressao.tabela({
          titulo: 'Extrato de ponto — ' + p.nome,
          sub: 'Controle interno · ' + nomeMes + ' · horário de Alagoas',
          colunas: [{ rot: 'Dia' }, { rot: 'Entrada' }, { rot: 'Saída' }],
          linhas: dias.map(([d, rs]) => {
            const [, mm, dd] = d.split('-');
            return [dd + '/' + mm,
              rs.filter((r) => r.tipo === 'entrada').map((r) => hora(r.quando)).join(', ') || '—',
              rs.filter((r) => r.tipo === 'saida').map((r) => hora(r.quando)).join(', ') || '—'];
          })
        });
      }).join('');
      Impressao.imprimir(html, { titulo: 'Extrato de ponto', tipo: 'lista' });
    });
  }

  window.Ponto = { telaTerminal, secaoAdmin, cartaoConta, telaExtrato, lerTerminal };
})();
