// =====================================================================
// MetaJus — Impressão
//   Impressao.documento(modelo, dados, assinante, dataISO) -> HTML da folha oficial
//   Impressao.tabela({titulo, sub, colunas, linhas, nota}) -> HTML de lista para papel
//   Impressao.imprimir(html, {titulo, tipo:'doc'|'lista'})
// A folha reproduz a FOLHA_MODELO.docx do Fórum (logo do TJAL, cabeçalho,
// brasão de Santa Luzia do Norte em marca-d'água e rodapé em caixa).
// =====================================================================
(function () {
  'use strict';

  const CAB = {
    l1: 'ESTADO DE ALAGOAS', l2: 'PODER JUDICIÁRIO',
    l3: 'JUÍZO DE DIREITO DA COMARCA DE SANTA LUZIA DO NORTE, ALAGOAS.',
    email: 'santaluzianorte@tjal.jus.br', whats: '(82) 99189-1229', tel: '(82) 4009-3894'
  };
  const ROD = {
    l1: 'CARTÓRIO DO ÚNICO OFÍCIO DE SANTA LUZIA DO NORTE  -  FÓRUM Deoclecio Feitosa',
    l2: 'Rua Imaculada Conceição, s/n, Centro – Santa Luzia do Norte-AL', fone: 'FONE/FAX: (0xx82) 4009-3894'
  };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  function dataExtenso(iso) {
    const [a, m, d] = String(iso || hojeISO()).slice(0, 10).split('-').map(Number);
    return `${String(d).padStart(2, '0')} de ${MESES[m - 1]} de ${a}`;
  }
  const dataCurta = (iso) => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';

  // Valor de um campo já pronto para o texto
  function formatar(campo, v) {
    if (v == null || v === '' || v === false) return '';
    if (campo && campo.tipo === 'data') return dataCurta(v);
    if (campo && campo.tipo === 'longo') return esc(v).replace(/\n/g, '<br>');
    return esc(v);
  }

  const cabecalho = () => `
    <div class="fl-cab">
      <img class="fl-logo" src="icons/pj-al-logo.png" alt="">
      <div class="fl-c1">${CAB.l1}</div>
      <div class="fl-c1">${CAB.l2}</div>
      <div class="fl-c2">${CAB.l3}</div>
      <div class="fl-c3"><span class="fl-nq"><b>E-mail:</b> ${CAB.email}</span> &nbsp;|&nbsp; <span class="fl-nq">WhatsApp/Balcão Virtual: ${CAB.whats}</span> &nbsp;|&nbsp; <span class="fl-nq">Tel.: ${CAB.tel}</span></div>
    </div>`;
  const rodape = () => `
    <div class="fl-rod"><div>${ROD.l1}</div><div>&#128205; ${ROD.l2} &nbsp;&nbsp;&nbsp; &#9742; ${ROD.fone}</div></div>`;

  function assinaturasHTML(lista) {
    return `<div class="fl-ass n${lista.length}">${lista.map((a) => `
      <div class="fl-ass1">${lista.length > 1 ? '<div class="fl-linha"></div>' : ''}
        <div class="fl-nome">${a.nome ? esc(a.nome) : '&nbsp;'}</div><div class="fl-cargo">${esc(a.cargo || '')}</div></div>`).join('')}</div>`;
  }

  // Monta a folha a partir de um modelo de js/modelos.js
  function documento(modelo, dados, assinante, dataISO, opcoes = {}) {
    const d = dados || {};
    const campos = Object.fromEntries((modelo.campos || []).map((c) => [c.id, c]));
    const f = (k) => {
      const v = formatar(campos[k], d[k]);
      if (v) return v;
      const rot = (campos[k] && campos[k].rot || k).replace(/\s*\(.*?\)\s*/g, '').toUpperCase();
      return opcoes.marcador ? opcoes.marcador(rot) : `<mark class="falta">[${esc(rot)}]</mark>`;
    };
    const a = { nome: assinante && assinante.nome || '', cargo: assinante && assinante.cargo || 'Servidor Judiciário' };
    const oficio = modelo.tipoDoc === 'oficio';
    const titulo = modelo.tituloDoc ? modelo.tituloDoc(f, d) : (oficio ? '' : 'CERTIDÃO');
    const pars = (modelo.corpo(f, d, a) || []).filter(Boolean);
    const ass = modelo.assinaturas ? modelo.assinaturas(d, a) : [a];
    const validade = modelo.validade || (modelo.validadeSe && modelo.validadeSe(d));
    const local = `Santa Luzia do Norte/AL, ${dataExtenso(dataISO)}.`;

    let miolo;
    if (oficio) {
      const destino = modelo.destinoTxt ? modelo.destinoTxt(f, d) : f('destino');
      const assunto = modelo.assunto || f('assunto');
      const vocativo = modelo.vocativo || (d.vocativo ? f('vocativo') : '');
      miolo = `
        <div class="fl-of-num">Ofício nº ${f('numero')} – JCSLN</div>
        <div class="fl-of-data">${local}</div>
        <div class="fl-of-dest">${destino}</div>
        <div class="fl-of-ass"><b>Assunto:</b> ${assunto}</div>
        ${vocativo ? `<div class="fl-of-voc">${vocativo}</div>` : ''}
        ${pars.map((p) => `<p class="fl-p">${p}</p>`).join('')}
        <p class="fl-of-at">Atenciosamente,</p>
        ${assinaturasHTML(ass)}`;
    } else {
      miolo = `
        <h1 class="fl-tit">${titulo}</h1>
        ${modelo.subtitulo ? `<div class="fl-sub">${esc(modelo.subtitulo)}</div>` : ''}
        ${pars.map((p) => `<p class="fl-p">${p}</p>`).join('')}
        <p class="fl-data">${local}</p>
        ${assinaturasHTML(ass)}
        ${validade ? `<p class="fl-nota">${esc(MODELOS_INFO.NOTA_VALIDADE)}</p>` : ''}`;
    }
    return `<div class="folha"><img class="fl-marca" src="icons/marca-dagua-pj.jpg" alt="">
      <div class="fl-corpo">${cabecalho()}${miolo}</div>${rodape()}</div>`;
  }

  // Folha timbrada com a cópia do(s) documento(s) fotografado(s) no balcão
  function copiaDocumento(fotos, { documento: nomeDoc, assinante, dataISO } = {}) {
    if (!fotos || !fotos.length) return '';
    // Espaço útil da folha para as fotos: ~140 mm de altura x 150 mm de largura
    const n = fotos.length;
    const empe = fotos.every((f) => f.h > f.w);
    const lado = empe && n === 2;                    // duas fotos em pé: lado a lado
    const hMax = lado ? 135 : n === 1 ? 140 : n === 2 ? 66 : 42;
    const wMax = lado ? 72 : 150;
    const imgs = fotos.map((f) => {
      const larg = Math.min(wMax, hMax * f.w / f.h);
      return `<img class="fl-cp-img" src="${f.src}" style="width:${larg.toFixed(1)}mm" alt="Cópia do documento">`;
    }).join('');
    const a = assinante || {};
    return `<div class="folha fl-copia"><img class="fl-marca" src="icons/marca-dagua-pj.jpg" alt="">
      <div class="fl-corpo">${cabecalho()}
        <h1 class="fl-cp-tit">CÓPIA DE DOCUMENTO</h1>
        <div class="fl-cp-sub">Documento apresentado no balcão de atendimento${nomeDoc ? ` — anexo: ${esc(nomeDoc)}` : ''}</div>
        <div class="fl-cp-fotos${lado ? ' lado' : ''}">${imgs}</div>
        <p class="fl-cp-txt">Cópia extraída do documento original apresentado nesta data.</p>
        <p class="fl-cp-txt">Santa Luzia do Norte/AL, ${dataExtenso(dataISO)}.</p>
        ${a.nome ? `<div class="fl-cp-ass"><div class="fl-nome">${esc(a.nome)}</div><div class="fl-cargo">${esc(a.cargo || '')}</div></div>` : ''}
      </div>${rodape()}</div>`;
  }

  // Lista/planilha em papel (cabeçalho compacto, tabela com cabeçalho repetido em cada página)
  function tabela({ titulo, sub, colunas, linhas, nota, por }) {
    const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    return `<div class="folha-lista">
      <div class="fll-cab"><img src="icons/pj-al-logo.png" alt=""><div><b>PODER JUDICIÁRIO DO ESTADO DE ALAGOAS</b><br>Juízo de Direito da Comarca de Santa Luzia do Norte</div></div>
      <h1>${esc(titulo)}</h1>
      ${sub ? `<div class="fll-sub">${esc(sub)}</div>` : ''}
      <table><thead><tr><th class="n">#</th>${colunas.map((c) => `<th${c.num ? ' class="num"' : ''}>${esc(c.rot || c)}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map((l, i) => `<tr><td class="n">${i + 1}</td>${l.map((v, j) => `<td${colunas[j] && colunas[j].num ? ' class="num"' : ''}>${v == null ? '' : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <div class="fll-rod">${linhas.length} linha(s) · impresso pelo MetaJus em ${quando}${por ? ' por ' + esc(por) : ''}${nota ? ' · ' + esc(nota) : ''}</div>
    </div>`;
  }

  function imprimir(html, opcoes = {}) {
    const titulo = opcoes.titulo || 'MetaJus';
    let tipo = opcoes.tipo || 'doc';
    let area = document.getElementById('areaImpressao');
    if (!area) { area = document.createElement('div'); area.id = 'areaImpressao'; document.body.appendChild(area); }
    area.querySelectorAll('img.pg-img').forEach((i) => { if (i.src.startsWith('blob:')) URL.revokeObjectURL(i.src); });
    area.innerHTML = html;
    area.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
    // No celular, a lista é desenhada como imagem de folha branca antes de imprimir:
    // assim o modo escuro do navegador (Samsung Internet etc.) não deixa a tabela preta.
    // Para o servidor nada muda: toca em Imprimir e abre a impressão do celular.
    // Documentos no celular: a folha é desenhada como imagem branca (html2canvas) antes de imprimir,
    // igual às listas — assim o modo escuro do celular não deixa a folha preta.
    // Se não der para desenhar, imprime do jeito de sempre.
    // iPhone/iPad: o iOS bloqueia a impressão no app instalado (ícone da tela de início).
    // Lá a folha vira um PDF e o botão "Imprimir" abre o Compartilhar do iPhone, que tem a opção Imprimir.
    if (ehIOS() && !opcoes.direto && (tipo === 'lista' || (tipo === 'doc' && area.querySelector('.folha')))) {
      return pdfIOS(area, titulo, tipo)
        .catch((e) => { console.error(e); imprimir(html, Object.assign({}, opcoes, { direto: true })); });
    }
    if (tipo === 'doc' && precisaImagem() && area.querySelector('.folha') && !opcoes.direto) {
      return folhasEmImagens(area)
        .then((h) => imprimir(h, { titulo, tipo: 'imagens' }))
        .catch((e) => { console.error(e); imprimir(html, Object.assign({}, opcoes, { direto: true })); });
    }
    if (tipo === 'lista' && precisaImagem()) {
      return listaEmImagens(area, titulo)
        .then((h) => imprimir(h, { titulo, tipo: 'imagens' }))
        .catch((e) => { console.error(e); aviso('Não consegui preparar a impressão: ' + (e.message || e)); });
    }
    let pag = document.getElementById('estiloPagina');
    if (!pag) { pag = document.createElement('style'); pag.id = 'estiloPagina'; document.head.appendChild(pag); }
    pag.textContent = tipo === 'lista' ? '@page { size: A4; margin: 12mm 11mm 14mm; }' : '@page { size: A4; margin: 0; }';
    // Listas no celular viram imagens (tipo 'imagens'); documentos imprimem como sempre imprimiram.
    const ehImagens = tipo === 'imagens';
    if (ehImagens) tipo = 'doc';
    const tituloAntes = document.title;
    document.title = titulo;
    document.body.classList.remove('imprimindo', 'imprimindo-lista', 'imprimindo-doc');
    document.body.classList.add('imprimindo', tipo === 'lista' ? 'imprimindo-lista' : 'imprimindo-doc');
    const fim = () => {
      document.body.classList.remove('imprimindo', 'imprimindo-lista', 'imprimindo-doc');
      document.title = tituloAntes;
      window.removeEventListener('afterprint', fim);
      document.removeEventListener('pointerdown', toque, true);
    };
    // Só para as listas-imagem no celular: o "afterprint" pode chegar antes da folha ser gerada,
    // então lá as classes saem quando a pessoa volta a tocar no app.
    const celular = ehImagens && ehCelular();
    const inicio = Date.now();
    const toque = () => { if (Date.now() - inicio > 1500) fim(); };
    if (celular) document.addEventListener('pointerdown', toque, true);
    else window.addEventListener('afterprint', fim);
    // iPhone/iPad (Safari ou ícone na tela de início): o iOS só abre a impressão se ela for chamada
    // NO MESMO TOQUE. Esperar as imagens (timbre, marca-d'água) carregarem fazia o iOS ignorar a
    // impressão em silêncio. Lá imprime na hora (as imagens já estão carregadas na prévia).
    if (ehIOS()) {
      let abriu = false;
      const marca = () => { abriu = true; };
      window.addEventListener('beforeprint', marca);
      try { window.print(); } catch (e) { console.error(e); }
      setTimeout(() => {
        window.removeEventListener('beforeprint', marca);
        if (!abriu) socorroIOS();
      }, 2500);
      return;
    }
    // Espera as imagens da folha carregarem antes de abrir a impressão
    const imgs = [...area.querySelectorAll('img')].filter((i) => !i.complete);
    Promise.all(imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; }))).then(() => {
      setTimeout(() => {
        // As classes só valem na impressão (@media print); se o celular não avisar
        // o fim da impressão, ficam até a próxima — na tela não mudam nada.
        try { window.print(); } catch (e) { fim(); throw e; }
        if (!celular) setTimeout(() => { if (document.title === titulo) document.title = tituloAntes; }, 5000);
      }, 60);
    });
  }

  // Só o Android (Samsung Internet etc.) escurece a folha no modo escuro; lá a folha vira imagem antes.
  // No iPhone a impressão precisa abrir no mesmo toque (o iOS ignora a impressão aberta depois de
  // alguns segundos), então lá imprime direto, como sempre imprimiu.
  function precisaImagem() { return /Android/i.test(navigator.userAgent); }
  function ehIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  }
  // Se o iPhone não abriu a impressão, mostra um botão grande: o novo toque libera a impressão.
  function socorroIOS() {
    if (document.getElementById('socorroIOS')) return;
    const d = document.createElement('div');
    d.id = 'socorroIOS'; d.className = 'pdf-espera';
    d.innerHTML = `<div class="pdf-caixa">
        <b>Toque para imprimir</b>
        <small>O iPhone pediu mais um toque para abrir a impressão.</small>
        <button type="button" class="btn primario" data-a="imp">Imprimir</button>
        <small>Se mesmo assim não abrir: abra o MetaJus pelo <b>Safari</b> (não pelo ícone da tela de início) e imprima de lá.</small>
        <button type="button" class="btn mini" data-a="fechar">Fechar</button>
      </div>`;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b && b.dataset.a === 'imp') { d.remove(); try { window.print(); } catch (er) { console.error(er); } return; }
      if (e.target === d || (b && b.dataset.a === 'fechar')) d.remove();
    });
    document.body.appendChild(d);
  }
  // ------------------- iPhone: PDF + Compartilhar > Imprimir -------------------
  async function pdfIOS(area, titulo, tipo) {
    if (tipo === 'lista') {
      const espera = telaEspera();
      const b = espera.querySelector('b'); if (b) b.textContent = 'Preparando a impressão…';
      try { const doc = await montarPdfLista(area, titulo); return prontoIOS(espera, await doc.save(), titulo, doc.getPageCount()); }
      catch (e) { espera.remove(); throw e; }
    }
    const html = await folhasEmImagens(area);
    const urls = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
    const espera = telaEspera();
    const b = espera.querySelector('b'); if (b) b.textContent = 'Preparando a impressão…';
    try {
      const { PDFDocument } = await carregarPdfLib();
      const doc = await PDFDocument.create();
      const W = 595.28, H = 841.89; // A4 em pontos
      for (const u of urls) {
        const img = await doc.embedJpg(await (await fetch(u)).arrayBuffer());
        doc.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
        URL.revokeObjectURL(u);
      }
      return prontoIOS(espera, await doc.save(), titulo, urls.length);
    } catch (e) { espera.remove(); throw e; }
  }
  function prontoIOS(espera, bytes, titulo, nPag) {
    const nome = (titulo || 'MetaJus').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) + '.pdf';
    const arquivo = new File([bytes], nome, { type: 'application/pdf' });
    const url = URL.createObjectURL(arquivo);
    const podeCompartilhar = !!(navigator.canShare && navigator.canShare({ files: [arquivo] }));
    espera.innerHTML = `<div class="pdf-caixa">
        <b>Pronto para imprimir</b><small>${nPag} folha(s)</small>
        <button type="button" class="btn primario" data-a="imp">Imprimir</button>
        <small>${podeCompartilhar ? 'Na janela que abrir, toque em <b>Imprimir</b> (se não aparecer, role a lista para baixo).' : 'O PDF vai abrir. Toque no botão de compartilhar e depois em <b>Imprimir</b>.'}</small>
        <a class="btn mini" href="${url}" target="_blank" rel="noopener" data-a="abrir">Abrir o PDF</a>
        <button type="button" class="btn mini" data-a="fechar">Fechar</button>
      </div>`;
    const fechar = () => { espera.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
    espera.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b && b.dataset.a === 'imp') {
        if (podeCompartilhar) {
          navigator.share({ files: [arquivo], title: titulo }).catch((er) => { if (er && er.name !== 'AbortError') window.open(url, '_blank'); });
        } else window.open(url, '_blank');
        return;
      }
      if (e.target === espera || (b && b.dataset.a === 'fechar')) fechar();
    });
  }
  function ehCelular() {
    return /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  }
  function aviso(msg) { if (window.UI && UI.toast) UI.toast(msg, 'erro'); else alert(msg); }

  // ------------------- Lista em PDF (celular) -------------------
  let libPdf = null;
  function carregarPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!libPdf) libPdf = new Promise((ok, erro) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
      sc.onload = () => ok(window.PDFLib);
      sc.onerror = () => { libPdf = null; erro(new Error('sem internet para montar o PDF')); };
      document.head.appendChild(sc);
    });
    return libPdf;
  }

  async function montarPdfLista(area, titulo) {
    {
      const { PDFDocument, StandardFonts, rgb } = await carregarPdfLib();
      const doc = await PDFDocument.create();
      doc.setTitle(titulo); doc.setCreator('MetaJus');
      const fN = await doc.embedFont(StandardFonts.Helvetica);
      const fB = await doc.embedFont(StandardFonts.HelveticaBold);
      let logo = null;
      try { logo = await doc.embedPng(await fetch('icons/pj-al-logo.png').then((r) => r.arrayBuffer())); } catch (_) {}

      // Troca caracteres que a fonte padrão do PDF não tem
      const okCh = new Map();
      const limpo = (t) => [...String(t == null ? '' : t).replace(/\s+/g, ' ').trim()].map((c) => {
        if (!okCh.has(c)) { try { fN.encodeText(c); fB.encodeText(c); okCh.set(c, c); } catch (_) { okCh.set(c, c === '✓' ? 'v' : c === '✕' ? 'x' : '?'); } }
        return okCh.get(c);
      }).join('');
      const larg = (t, f, tam) => f.widthOfTextAtSize(t, tam);
      const quebrar = (t, f, tam, max) => {
        const linhas = []; let atual = '';
        for (const p of t.split(' ')) {
          const tenta = atual ? atual + ' ' + p : p;
          if (larg(tenta, f, tam) <= max) { atual = tenta; continue; }
          if (atual) linhas.push(atual);
          atual = p;
          while (larg(atual, f, tam) > max && atual.length > 1) { // palavra maior que a coluna
            let k = atual.length; while (k > 1 && larg(atual.slice(0, k), f, tam) > max) k--;
            linhas.push(atual.slice(0, k)); atual = atual.slice(k);
          }
        }
        if (atual || !linhas.length) linhas.push(atual);
        return linhas;
      };

      const W = 595.28, H = 841.89, ML = 31, MR = 31, MT = 34, MB = 40;
      const LW = W - ML - MR;
      const PRETO = rgb(0, 0, 0), CINZA = rgb(0.27, 0.27, 0.27), BORDA = rgb(0.55, 0.55, 0.55);
      const CAB_FUNDO = rgb(0.875, 0.902, 0.949), ZEBRA = rgb(0.957, 0.965, 0.98);
      const T = 8.6, TC = 8, PAD = 3, LH = T * 1.25;
      const paginas = [];
      let pg, y;
      const novaPagina = () => { pg = doc.addPage([W, H]); paginas.push(pg); y = H - MT; };
      const texto = (t, x, yy, f, tam, cor) => pg.drawText(t, { x, y: yy, font: f, size: tam, color: cor || PRETO });

      for (const folha of area.querySelectorAll('.folha-lista')) {
        novaPagina();
        // Cabeçalho do Judiciário
        let xT = ML;
        if (logo) { const h = 30, w = logo.width / logo.height * h; pg.drawImage(logo, { x: ML, y: y - h, width: w, height: h }); xT = ML + w + 7; }
        texto(limpo('PODER JUDICIÁRIO DO ESTADO DE ALAGOAS'), xT, y - 11, fB, 9);
        texto(limpo('Juízo de Direito da Comarca de Santa Luzia do Norte'), xT, y - 22, fN, 9);
        y -= 35;
        pg.drawLine({ start: { x: ML, y }, end: { x: W - MR, y }, thickness: 0.8, color: PRETO });
        y -= 20;
        const h1 = folha.querySelector('h1');
        if (h1) for (const l of quebrar(limpo(h1.textContent), fB, 13.5, LW)) { texto(l, ML, y, fB, 13.5); y -= 16; }
        const sub = folha.querySelector('.fll-sub');
        if (sub) { for (const l of quebrar(limpo(sub.textContent), fN, 8.6, LW)) { texto(l, ML, y, fN, 8.6, CINZA); y -= 11; } }
        y -= 6;

        // Tabela
        const cab = [...folha.querySelectorAll('thead th')].map((th) => limpo(th.textContent));
        const linhas = [...folha.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => limpo(td.textContent)));
        const nCol = cab.length;
        // Larguras: pelo maior texto de cada coluna, sem passar do espaço da folha
        const nat = cab.map((c, j) => {
          let m = larg(c, fB, TC);
          for (const l of linhas) m = Math.max(m, larg(l[j] || '', fN, T));
          return Math.min(m, 260) + PAD * 2 + 1;
        });
        let soma = nat.reduce((a, b) => a + b, 0);
        let ws = nat.slice();
        if (soma > LW) {
          // encolhe só as colunas largas (as de texto), mantendo as estreitas inteiras
          const fixo = nat.map((w) => w <= 70);
          const somaFixo = nat.reduce((a, w, j) => a + (fixo[j] ? w : 0), 0);
          const somaVar = soma - somaFixo;
          ws = nat.map((w, j) => fixo[j] ? w : w * (LW - somaFixo) / somaVar);
        } else ws = nat.map((w) => w * LW / soma);
        const xs = []; let acc = ML; ws.forEach((w) => { xs.push(acc); acc += w; });
        const alinhaDir = cab.map((c, j) => j === 0 || [...folha.querySelectorAll('thead th')][j].classList.contains('num'));

        const desenharCab = () => {
          const ls = cab.map((c, j) => quebrar(c, fB, TC, ws[j] - PAD * 2));
          const h = Math.max(...ls.map((x) => x.length)) * TC * 1.25 + PAD * 2;
          pg.drawRectangle({ x: ML, y: y - h, width: LW, height: h, color: CAB_FUNDO, borderColor: BORDA, borderWidth: 0.5 });
          ls.forEach((l, j) => {
            if (j) pg.drawLine({ start: { x: xs[j], y }, end: { x: xs[j], y: y - h }, thickness: 0.5, color: BORDA });
            l.forEach((t, k) => texto(t, alinhaDir[j] ? xs[j] + ws[j] - PAD - larg(t, fB, TC) : xs[j] + PAD, y - PAD - TC - k * TC * 1.25 + 1.5, fB, TC));
          });
          y -= h;
        };
        desenharCab();
        linhas.forEach((l, i) => {
          const ls = l.map((v, j) => quebrar(v, fN, T, ws[j] - PAD * 2));
          const h = Math.max(1, ...ls.map((x) => x.length)) * LH + PAD * 2 - 2;
          if (y - h < MB) { novaPagina(); desenharCab(); }
          pg.drawRectangle({ x: ML, y: y - h, width: LW, height: h, color: i % 2 ? ZEBRA : rgb(1, 1, 1), borderColor: BORDA, borderWidth: 0.5 });
          ls.forEach((ll, j) => {
            if (j) pg.drawLine({ start: { x: xs[j], y }, end: { x: xs[j], y: y - h }, thickness: 0.5, color: BORDA });
            ll.forEach((t, k) => texto(t, alinhaDir[j] ? xs[j] + ws[j] - PAD - larg(t, fN, T) : xs[j] + PAD, y - PAD - T - k * LH + 1.5, fN, T, j === 0 ? CINZA : PRETO));
          });
          y -= h;
        });
        const rod = folha.querySelector('.fll-rod');
        if (rod) {
          y -= 12;
          if (y < MB) { novaPagina(); }
          for (const l of quebrar(limpo(rod.textContent), fN, 7.8, LW)) { texto(l, ML, y, fN, 7.8, CINZA); y -= 10; }
        }
      }
      // Número das folhas
      paginas.forEach((p, i) => {
        const t = `${i + 1}/${paginas.length}`;
        p.drawText(t, { x: W - MR - fN.widthOfTextAtSize(t, 8), y: 20, font: fN, size: 8, color: CINZA });
      });

      return doc;
    }
  }
  async function pdfLista(area, titulo) {
    const espera = telaEspera();
    try { const doc = await montarPdfLista(area, titulo); await prontoPdf(espera, doc, titulo, doc.getPageCount()); }
    catch (e) { espera.remove(); throw e; }
  }

  // Lista -> PDF -> imagens das folhas (pdf.js), para imprimir no celular sempre em branco
  const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/build/';
  async function listaEmImagens(area, titulo) {
    const espera = telaEspera();
    const msg = (t) => { const b = espera.querySelector('b'); if (b) b.textContent = t; };
    msg('Preparando a impressão…');
    try {
      const doc = await montarPdfLista(area, titulo);
      const bytes = await doc.save();
      const pdfjs = await import(window.__PDFJS || PDFJS_CDN + 'pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = window.__PDFJS_WORKER || PDFJS_CDN + 'pdf.worker.min.mjs';
      const pdf = await pdfjs.getDocument({ data: bytes }).promise;
      const imgs = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        if (pdf.numPages > 1) msg(`Preparando a impressão… folha ${i} de ${pdf.numPages}`);
        const pg = await pdf.getPage(i);
        const vp = pg.getViewport({ scale: 2.4 });
        const cv = document.createElement('canvas');
        cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        await pg.render({ canvasContext: cx, viewport: vp, canvas: cv }).promise;
        const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.9));
        imgs.push(URL.createObjectURL(blob));
      }
      pdf.destroy && pdf.destroy();
      espera.remove();
      return imgs.map((u) => `<img class="pg-img" src="${u}" alt="">`).join('');
    } catch (e) { espera.remove(); throw e; }
  }

  // Mostra a janela "PDF pronto" com os botões
  async function prontoPdf(espera, doc, titulo, nPag) {
    const bytes = await doc.save();
    const nome = (titulo || 'MetaJus').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) + '.pdf';
    const arquivo = new File([bytes], nome, { type: 'application/pdf' });
    const url = URL.createObjectURL(arquivo);
    espera.innerHTML = `<div class="pdf-caixa">
        <b>PDF pronto</b><small>${nPag} folha(s) · ${nome}</small>
        <a class="btn primario" href="${url}" target="_blank" rel="noopener" data-a="abrir">Abrir PDF para imprimir</a>
        <a class="btn" href="${url}" download="${nome}" data-a="baixar">Salvar no celular</a>
        <button type="button" class="btn mini" data-a="fechar">Fechar</button>
      </div>`;
    espera.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (e.target === espera || (b && b.dataset.a === 'fechar')) { espera.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    });
  }
  function telaEspera() {
    const espera = document.createElement('div');
    espera.className = 'pdf-espera';
    espera.innerHTML = '<div class="pdf-caixa"><b>Preparando o PDF…</b></div>';
    document.body.appendChild(espera);
    return espera;
  }

  // ------------------- Documentos (folha timbrada) em PDF (celular) -------------------
  // Cada folha é desenhada numa imagem (fora da tela, sempre branca) e posta numa página A4.
  function cssDasFolhas(destacar = false) {
    let css = '';
    for (const sh of document.styleSheets) {
      let regras; try { regras = sh.cssRules; } catch (_) { continue; }
      for (const r of regras) {
        if (r.type !== 1) continue; // só regras simples (fora de @media)
        const sel = r.selectorText || '';
        if (/folha-lista|contenteditable|atd-|#atd/.test(sel)) continue;
        if (/\.(folha|fl-)/.test(sel)) css += r.cssText + '\n';
      }
    }
    // na impressão os campos que faltam saem sem o fundo amarelo; na prévia continuam destacados
    return css + (destacar ? '' : '.folha mark.falta{background:none;color:#000;font-weight:700;padding:0}') + '.folha{margin:0;box-shadow:none;border-radius:0}';
  }
  const cacheImg = new Map();
  async function paraDataURL(src) {
    if (!src || src.startsWith('data:')) return src;
    if (cacheImg.has(src)) return cacheImg.get(src);
    const blob = await fetch(src).then((r) => r.blob());
    const d = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); });
    cacheImg.set(src, d);
    return d;
  }
  function carregarImagem(url) {
    return new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error('não consegui desenhar a folha')); i.src = url; });
  }

  let libH2c = null;
  function carregarHtml2canvas() {
    if (window.html2canvas) return Promise.resolve(window.html2canvas);
    if (!libH2c) libH2c = new Promise((ok, erro) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
      sc.onload = () => (window.html2canvas ? ok(window.html2canvas) : (libH2c = null, erro(new Error('html2canvas não carregou'))));
      sc.onerror = () => { libH2c = null; erro(new Error('sem internet')); };
      document.head.appendChild(sc);
    });
    return libH2c;
  }
  // confere se a folha desenhada é clara (cantos brancos), e não pintada de escuro
  function folhaClara(cv) {
    try {
      const cx = cv.getContext('2d'); const w = cv.width, h = cv.height;
      const pts = [[8, 8], [w - 9, 8], [8, Math.round(h * 0.5)], [w - 9, Math.round(h * 0.5)]];
      let soma = 0;
      for (const [x, y] of pts) { const d = cx.getImageData(x, y, 1, 1).data; soma += (d[0] + d[1] + d[2]) / 3; }
      return soma / pts.length > 200;
    } catch (_) { return true; }
  }

  // Desenha uma folha (já montada dentro de uma caixa na página) num canvas branco.
  // 1º jeito: imagem SVG com o próprio HTML (texto idêntico ao da tela);
  // 2º jeito (se o 1º falhar ou sair escuro): html2canvas.
  async function desenharFolha(cl, WPX, altura, esc, css, destacar = false) {
    try {
      const cl2 = cl.cloneNode(true);
      for (const img of cl2.querySelectorAll('img')) {
        try { img.setAttribute('src', await paraDataURL(img.getAttribute('src'))); } catch (_) { img.remove(); }
      }
      const xhtml = new XMLSerializer().serializeToString(cl2);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WPX}" height="${altura}"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${WPX}px;background:#fff;color:#000"><style>${css.replace(/</g, '\\3c ')}</style>${xhtml}</div></foreignObject></svg>`;
      const im = await carregarImagem('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      const cv = document.createElement('canvas');
      cv.width = Math.round(WPX * esc); cv.height = Math.round(altura * esc);
      const cx = cv.getContext('2d');
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.drawImage(im, 0, 0, cv.width, cv.height);
      if (folhaClara(cv)) return cv;
    } catch (e) { console.warn('folha em SVG', e); }
    const h2c = await carregarHtml2canvas();
    // O html2canvas pinta o fundo de um destaque que quebra de linha como um retângulo inteiro por
    // cima do texto (sumiam palavras). Aqui os campos que faltam ficam só com a letra colorida.
    cl.querySelectorAll('mark').forEach((m) => { m.style.background = 'none'; m.style.padding = '0'; m.style.color = destacar ? '#a15c00' : '#000'; });
    const cv = await h2c(cl, { scale: esc, backgroundColor: '#ffffff', logging: false, width: WPX, height: altura, windowWidth: WPX });
    if (!folhaClara(cv)) throw new Error('a folha saiu escura');
    return cv;
  }

  // Documentos no celular: cada folha vira uma imagem branca antes de imprimir
  // (o modo escuro do navegador/app instalado deixava a folha preta).
  async function folhasEmImagens(area) {
    const espera = telaEspera();
    const b = espera.querySelector('b'); if (b) b.textContent = 'Preparando a impressão…';
    const caixa = document.createElement('div');
    // a folha fica atrás da tela "Preparando…" (fora da tela o html2canvas pode sair em branco)
    espera.style.background = 'rgba(0,0,0,.92)';
    caixa.style.cssText = 'position:fixed;left:0;top:0;width:210mm;background:#fff;color:#000;z-index:9998;';
    document.body.appendChild(caixa);
    try {
      const css = cssDasFolhas();
      const folhas = [...area.querySelectorAll('.folha')];
      const PX_MM = 96 / 25.4, WPX = Math.round(210 * PX_MM), HPX = Math.round(297 * PX_MM);
      const ESC = 2.4; // ~230 dpi
      const urls = [];
      for (const f of folhas) {
        const cl = f.cloneNode(true);
        cl.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
        caixa.innerHTML = `<style>${css}</style>`; caixa.appendChild(cl);
        await Promise.all([...cl.querySelectorAll('img')].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
        const altura = Math.max(HPX, Math.ceil(cl.getBoundingClientRect().height));
        const im = { cv: await desenharFolha(cl, WPX, altura, ESC, css) };
        const nFolhas = Math.ceil(altura / HPX - 0.02);
        for (let k = 0; k < nFolhas; k++) {
          const cv = document.createElement('canvas');
          cv.width = Math.round(WPX * ESC); cv.height = Math.round(HPX * ESC);
          const cx = cv.getContext('2d');
          cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
          cx.drawImage(im.cv, 0, Math.round(k * HPX * ESC), cv.width, cv.height, 0, 0, cv.width, cv.height);
          if (!folhaClara(cv)) throw new Error('a folha saiu escura');
          const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
          if (!blob) throw new Error('não consegui desenhar a folha');
          urls.push(URL.createObjectURL(blob));
        }
      }
      return urls.map((u) => `<img class="pg-img" src="${u}" alt="">`).join('');
    } finally { caixa.remove(); espera.remove(); }
  }

  // Prévia no celular: "foto" branca das folhas (o modo escuro do celular escurece a página,
  // mas não escurece imagens). Devolve um canvas com as folhas uma embaixo da outra.
  async function fotoFolhas(folhas, esc = 1.3, vao = 16) {
    if (!folhas.length) return null;
    const css = cssDasFolhas(true);
    const caixa = document.createElement('div');
    caixa.style.cssText = 'position:fixed;left:0;top:0;width:210mm;opacity:0;pointer-events:none;';
    document.body.appendChild(caixa);
    try {
      const WPX = Math.round(210 * 96 / 25.4);
      const partes = [];
      for (const f of folhas) {
        const cl = f.cloneNode(true);
        cl.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
        caixa.innerHTML = ''; caixa.appendChild(cl);
        await Promise.all([...cl.querySelectorAll('img')].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
        const alt = Math.ceil(cl.getBoundingClientRect().height);
        partes.push(await desenharFolha(cl, WPX, alt, esc, css, true));
      }
      const cv = document.createElement('canvas');
      cv.width = partes[0].width;
      cv.height = partes.reduce((t, p) => t + p.height, 0) + Math.round(vao * esc) * (partes.length - 1);
      const cx = cv.getContext('2d');
      cx.fillStyle = '#c9ced8'; cx.fillRect(0, 0, cv.width, cv.height);
      let y = 0; for (const p of partes) { cx.drawImage(p, 0, y); y += p.height + Math.round(vao * esc); }
      return cv;
    } finally { caixa.remove(); }
  }

  window.Impressao = { documento, copiaDocumento, tabela, imprimir, pdfLista, ehCelular, _folhasEmImagens: folhasEmImagens, fotoFolhas, dataExtenso, hojeISO, CAB, ROD };
})();
