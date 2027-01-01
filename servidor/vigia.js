'use strict';
/* VIGIA: o servidor lê tudo sozinho, sem ninguém com a página aberta (pedido de 26/12/2026: "o sistema deve atualizar a cada 30 segundos no backend e todos que entrarem não precisarem ficar esperando").
   Cada módulo é uma tarefa com o seu ritmo. Uma volta só começa quando a anterior do mesmo módulo terminou: se o JMS demora ou o servidor é pequeno, o ritmo cai sozinho em vez de acumular pedidos.
   As pesadas andam uma de cada vez, na ordem da lista, e esperam a primeira volta das de cima. Sem token do JMS nada anda: ele só entra quando alguém cola.
   Quanto cada volta levou fica em ver(), só com tempos: é assim que se sabe quanto a hospedagem aguenta. */
const PASSO = 1000, DESCANSO = 3e3, FALHOU = 15e3;

/** tarefas = [{ nome, cada: ms, volta(): Promise, pesada?, depoisDe?: nome ou nomes }]; op = { pode(): tem token?, calma?(tarefa): quantas vezes mais devagar (gasto.js, presenca.js), apertado?(): falta memória, e as que não são da TV andam uma de cada vez (aperto.js), dentro?(nome, f): roda f marcando de quem é o gasto (gasto.js), relogio?, passo?, descanso? (os dois últimos só nos testes) } */
function criarVigia(tarefas, op) {
  const agora = op.relogio || Date.now, calma = op.calma || (() => 1), apertado = op.apertado || (() => false), dentro = op.dentro || ((nome, f) => f()), { passo = PASSO, descanso = DESCANSO } = op, T = tarefas.map((t) => Object.assign({ indo: null, inicio: 0, proxima: 0, voltas: 0, em: 0, durou: 0, ritmo: 0, falhas: 0, erro: '' }, t)), achar = (n) => T.find((t) => t.nome === n); let relogio = null;
  function andar(t) {
    const ini = agora(); if (t.inicio) t.ritmo = ini - t.inicio; t.inicio = ini;
    t.indo = Promise.resolve().then(() => dentro(t.nome, () => t.volta())).then((pronta) => { t.durou = agora() - ini; t.erro = ''; if (pronta === false) { t.proxima = agora() + descanso; return; } t.voltas++; t.em = agora(); t.proxima = Math.max(ini + t.cada * calma(t), agora() + descanso); },
      (e) => { t.durou = agora() - ini; t.falhas++; t.erro = String((e && e.message) || e).slice(0, 120); t.proxima = agora() + FALHOU; }).finally(() => { t.indo = null; });
    return t.indo;
  }
  /** uma olhada: põe para andar o que já passou da hora. Volta false = ainda lendo, tenta de novo logo */
  function olhar() {
    if (!op.pode()) return; const t0 = agora(), aperto = apertado(), sozinha = (t) => t.pesada || (aperto && !t.daTv);
    for (const t of aperto ? T.slice().sort((a, b) => a.proxima - b.proxima) : T) {   // uma de cada vez: a que espera há mais tempo primeiro, senão as do fim da lista nunca andavam
      // a hora foi marcada no ritmo daquela volta: se ele melhorou (virou o mês, chegou alguém), vale o de agora. Em 31/12/2026, às 21h, a conta do mês zerou e tudo ainda esperou meia hora
      const cedo = t.em && !t.erro ? Math.max(t.inicio + t.cada * calma(t), t.em + descanso) : Infinity;
      if (t.indo || t0 < Math.min(t.proxima, cedo) || [].concat(t.depoisDe || []).some((n) => !achar(n).voltas) || (sozinha(t) && T.some((x) => sozinha(x) && x.indo))) continue; andar(t);
    }
  }
  /** chegou alguém depois de um tempo sem ninguém: o que já passou do ritmo normal anda agora */
  const acordar = () => { for (const t of T) if (!t.indo && !t.erro && t.em) t.proxima = Math.min(t.proxima, t.inicio + t.cada * calma(t)); olhar(); };
  /** outro token: tudo de novo já */
  const recomecar = () => { for (const t of T) t.proxima = 0; };
  /** o servidor anterior já tinha terminado a primeira volta destas (passagem.js): quem depende delas não espera outra */
  const jaLidas = (nomes) => { for (const t of T) if (nomes.includes(t.nome) && !t.voltas) t.voltas = 1; };
  return {
    olhar, acordar, recomecar, jaLidas, lidas: () => T.filter((t) => t.voltas).map((t) => t.nome), ligar() { if (!relogio) { relogio = setInterval(olhar, passo); relogio.unref(); } }, desligar() { clearInterval(relogio); relogio = null; },
    ver: () => Object.fromEntries(T.map((t) => [t.nome, { voltas: t.voltas, em: t.em, durou: t.durou, ritmo: t.ritmo, falhas: t.falhas, erro: t.erro, lendo: !!t.indo }]))
  };
}
module.exports = { criarVigia };
