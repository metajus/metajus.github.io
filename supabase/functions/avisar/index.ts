// MetaJus · função "avisar" (avisos no celular). Arquivo único para colar no editor do Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Web Push (RFC 8291 + RFC 8292/VAPID) só com Web Crypto — funciona no Deno (Supabase) e no Node.
const te = new TextEncoder();
const b64u = (buf) => {
  const b = new Uint8Array(buf); let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const deB64u = (str) => {
  const s = String(str).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const junta = (...partes) => {
  const n = partes.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; } return out;
};
async function hmac(chave, dados) {
  const k = await crypto.subtle.importKey('raw', chave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, dados));
}
// HKDF de um passo só (saída <= 32 bytes), como na RFC 8291
async function hkdf(sal, ikm, info, tam) {
  const prk = await hmac(sal, ikm);
  return (await hmac(prk, junta(info, new Uint8Array([1])))).slice(0, tam);
}
const jwkPub = (raw, d) => ({ kty: 'EC', crv: 'P-256', x: b64u(raw.slice(1, 33)), y: b64u(raw.slice(33, 65)), ...(d ? { d } : {}), ext: true });

// Novas chaves VAPID: { publica (base64url, 65 bytes), privada (JWK) }
async function gerarChavesVapid() {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', par.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  return { publica: b64u(raw), privada: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d } };
}

// Criptografa a mensagem para um aparelho (aes128gcm). 'teste' permite fixar sal e chave temporária.
async function criptografar(texto, p256dh, auth, teste) {
  const uaPub = deB64u(p256dh), segredo = deB64u(auth);
  let asPriv, asPub;
  if (teste) {
    asPub = deB64u(teste.asPublica);
    asPriv = await crypto.subtle.importKey('jwk', jwkPub(asPub, teste.asPrivada), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const par = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPriv = par.privateKey; asPub = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPriv, 256));
  const ikm = await hkdf(segredo, ecdh, junta(te.encode('WebPush: info'), new Uint8Array([0]), uaPub, asPub), 32);
  const sal = teste ? deB64u(teste.sal) : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, junta(te.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16);
  const nonce = await hkdf(sal, ikm, junta(te.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12);
  const claro = junta(typeof texto === 'string' ? te.encode(texto) : texto, new Uint8Array([2]));
  const k = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cifra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, claro));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return junta(sal, rs, new Uint8Array([asPub.length]), asPub, cifra);
}

// Assinatura VAPID (JWT ES256)
async function cabecalhoVapid(endpoint, chaves, contato) {
  const aud = new URL(endpoint).origin;
  const cab = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const corpo = b64u(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contato })));
  const k = await crypto.subtle.importKey('jwk', { ...chaves.privada, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const ass = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, te.encode(cab + '.' + corpo)));
  return 'vapid t=' + cab + '.' + corpo + '.' + b64u(ass) + ', k=' + chaves.publica;
}

// Envia para um aparelho. Devolve o status HTTP (404/410 = inscrição vencida).
async function enviar(inscricao, dados, chaves, contato) {
  const corpo = await criptografar(JSON.stringify(dados), inscricao.p256dh, inscricao.auth);
  const r = await fetch(inscricao.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await cabecalhoVapid(inscricao.endpoint, chaves, contato),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: '86400', Urgency: 'high'
    },
    body: corpo
  });
  try { await r.arrayBuffer(); } catch (_) { /* ignora */ }
  return r.status;
}

// ---------------- Função "avisar" do MetaJus ----------------
// Recebe do app: { acao: 'chave' | 'teste' | 'avisar', tabela, id, evento }
// Confere quem está chamando, descobre QUEM deve ser avisado e manda a notificação
// para os aparelhos dessas pessoas. As chaves do aviso são criadas sozinhas na 1ª vez.

const CONTATO = 'mailto:santaluzianorte@tjal.jus.br';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const MAGISTRADO = 'Magistrado(a)';
const RECENTE_MS = 15 * 60 * 1000;

function chaveDoServidor() {
  try {
    const j = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (j.default) return j.default;
    const v = Object.values(j)[0]; if (v) return v;
  } catch (_) { /* usa a antiga */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}

async function obterChaves(adm) {
  let { data } = await adm.from('push_config').select('publica, privada').eq('id', 1).maybeSingle();
  if (!data) {
    const novas = await gerarChavesVapid();
    await adm.from('push_config').upsert({ id: 1, publica: novas.publica, privada: novas.privada }, { onConflict: 'id', ignoreDuplicates: true });
    ({ data } = await adm.from('push_config').select('publica, privada').eq('id', 1).maybeSingle());
  }
  if (!data) throw new Error('Não foi possível preparar as chaves dos avisos.');
  return data;
}

const recente = (iso) => iso && (Date.now() - new Date(iso).getTime()) < RECENTE_MS;
const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const STATUS_TXT = { pendente: 'reaberto', andamento: 'em andamento', cumprida: 'cumprida ✅', recusada: 'respondida', cancelada: 'cancelada' };

// Pessoas de um setor (aviso "para todos do setor") — o Magistrado NUNCA entra em aviso geral
// setor 'Equipe' = todos os servidores
async function doSetor(adm, setor, extra) {
  const { data } = await adm.from('usuarios').select('id, setor, cargo, cargo_pedido, especialidades').eq('status', 'aprovado');
  return (data || []).filter((u) => u.cargo !== MAGISTRADO && u.cargo_pedido !== MAGISTRADO &&
    (setor === 'Equipe' || u.setor === setor || u.setor === 'Híbrido' || (extra && (u.especialidades || []).includes(extra)))).map((u) => u.id);
}

async function montar(adm, eu, tabela, id, evento) {
  if (tabela === 'balcao_pedidos') {
    const { data: r } = await adm.from('balcao_pedidos').select('*').eq('id', id).maybeSingle();
    if (!r) throw new Error('Pedido não encontrado.');
    const proc = r.numero ? 'Proc. ' + r.numero : '';
    const url = '#/balcao?aba=' + (evento === 'novo' ? 'para' : 'extrato') + '&id=' + r.id;
    if (evento === 'novo') {
      if (r.autor_id !== eu.id || !recente(r.criado_em)) throw new Error('Sem permissão.');
      const alvos = r.destinatarios && r.destinatarios.length ? r.destinatarios : await doSetor(adm, r.destino);
      let titulo, corpo;
      if (r.tipo === 'magistrado') {
        const quem = r.solicitante_tipo === 'Parte sem advogado' ? 'Parte sem advogado' : r.solicitante_tipo === 'Outro' ? '' : 'Advogado(a)';
        titulo = 'Pedido de atendimento';
        corpo = corta(`${quem} ${r.solicitante_nome || ''}${r.solicitante_oab ? ' (OAB ' + r.solicitante_oab + ')' : ''} deseja: ${r.assunto}. ${proc}`, 180);
      } else if (r.tipo === 'mensagem') {
        titulo = (r.destino === 'Equipe' ? 'Mensagem para a equipe · ' : 'Mensagem de ') + corta(eu.nome, 40);
        corpo = corta((r.numero ? proc + ' — ' : '') + (r.observacao || ''), 180);
      } else {
        titulo = 'Nova diligência do balcão';
        corpo = corta(`${r.assunto} · ${proc}${r.solicitante_nome ? ' · pedido por ' + r.solicitante_nome : ''}`, 180);
      }
      return { alvos, dados: { titulo, corpo, url, tag: 'balcao-' + r.id } };
    }
    if (evento === 'resposta') {
      const h = (r.historico || [])[r.historico.length - 1];
      if (!h || h.por !== eu.id || !recente(h.em)) throw new Error('Sem permissão.');
      // "Ciente" numa mensagem à equipe não gera aviso (quem enviou acompanha pelo Extrato)
      if (r.destino === 'Equipe' && h.status === 'ciente') return { alvos: [], dados: {} };
      const alvos = [r.autor_id, ...(r.destinatarios || [])];
      const txt = h.texto ? ': ' + h.texto : '';
      const titulo = r.tipo === 'diligencia' ? 'Diligência ' + STATUS_TXT[h.status] : corta(eu.nome, 40) + (h.status === 'cancelada' ? ' cancelou o pedido' : ' respondeu');
      const corpo = corta((proc ? proc + ' — ' : '') + (h.texto || STATUS_TXT[h.status]) + (r.tipo === 'diligencia' ? ' (por ' + eu.nome + ')' : ''), 180);
      return { alvos, dados: { titulo, corpo: corpo || txt, url, tag: 'balcao-' + r.id } };
    }
  }
  if (tabela === 'comandos' && evento === 'novo') {
    const { data: c } = await adm.from('comandos').select('*').eq('id', id).maybeSingle();
    if (!c || c.autor_id !== eu.id || !recente(c.criado_em)) throw new Error('Sem permissão.');
    const alvos = c.destinatario_id ? [c.destinatario_id] : await doSetor(adm, c.destino, c.urgencia);
    return { alvos, dados: { titulo: 'Comando do Gabinete · ' + c.urgencia, corpo: corta(`Proc. ${c.numero} — ${c.texto}`, 180), url: '#/gabinete', tag: 'cmd-' + c.id } };
  }
  if (tabela === 'repasses' && evento === 'novo') {
    const { data: p } = await adm.from('repasses').select('*').eq('id', id).maybeSingle();
    if (!p || p.autor_id !== eu.id || !recente(p.criado_em)) throw new Error('Sem permissão.');
    return { alvos: [p.destinatario_id], dados: { titulo: 'Repasse de diligência: ' + p.tipo, corpo: corta(`Proc. ${p.numero} — de ${eu.nome}${p.observacao ? ': ' + p.observacao : ''}`, 180), url: '#/repasses', tag: 'rep-' + p.id } };
  }
  throw new Error('Aviso desconhecido.');
}

async function mandar(adm, chaves, alvos, dados) {
  if (!alvos.length) return 0;
  const { data: subs } = await adm.from('push_inscricoes').select('endpoint, p256dh, auth').in('usuario_id', alvos);
  let ok = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      const st = await enviar(s, dados, chaves, CONTATO);
      if (st === 404 || st === 410) await adm.from('push_inscricoes').delete().eq('endpoint', s.endpoint);
      else if (st >= 200 && st < 300) ok++;
      else console.log('aviso recusado', st, new URL(s.endpoint).host);
    } catch (e) { console.log('falha ao avisar', String(e)); }
  }));
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    const adm = createClient(Deno.env.get('SUPABASE_URL'), chaveDoServidor(), { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: ud, error: ue } = await adm.auth.getUser(token);
    if (ue || !ud || !ud.user) return resp({ erro: 'Entre no MetaJus novamente.' }, 401);
    const { data: eu } = await adm.from('usuarios').select('id, nome, status, cargo').eq('id', ud.user.id).maybeSingle();
    if (!eu || eu.status !== 'aprovado') return resp({ erro: 'Sem permissão.' }, 403);

    const chaves = await obterChaves(adm);
    const b = await req.json().catch(() => ({}));
    if (b.acao === 'chave') return resp({ publica: chaves.publica });
    if (b.acao === 'teste') {
      const n = await mandar(adm, chaves, [eu.id], { titulo: 'MetaJus', corpo: 'Os avisos estão funcionando neste aparelho. ✅', url: '#/conta', tag: 'teste' });
      return resp({ enviados: n });
    }
    if (b.acao === 'avisar') {
      const { alvos, dados } = await montar(adm, eu, b.tabela, Number(b.id), b.evento);
      const unicos = [...new Set(alvos.filter((x) => x && x !== eu.id))];
      return resp({ enviados: await mandar(adm, chaves, unicos, dados), pessoas: unicos.length });
    }
    return resp({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) {
    return resp({ erro: String((e && e.message) || e) }, 400);
  }
});
