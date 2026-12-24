'use strict';
/* A biblioteca do Excel tem quase 1 MB: só é baixada quando alguém pede uma planilha, para a página abrir rápido no celular */
(function (root) {
  let pedido = null;
  /** espera a biblioteca (ExcelJS) estar pronta; com falha, o próximo clique tenta de novo */
  root.comExcel = () => root.ExcelJS ? Promise.resolve() : pedido || (pedido = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = '/lib/exceljs.min.js';
    s.onload = () => ok(); s.onerror = () => { pedido = null; s.remove(); no(new Error('a biblioteca do Excel não carregou: confira a internet e tente de novo')); };
    document.head.append(s);
  }));
})(window);
