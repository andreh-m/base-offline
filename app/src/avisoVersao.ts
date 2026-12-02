/**
 * Aviso de versão nova pelo servidor: quando sai uma versão (publicar-local ou espelho do
 * GitHub), a API grava a linha 'atual' da tabela versoes; o PowerSync entrega essa mudança em
 * segundos a todo aparelho conectado (app aberto ou em segundo plano) e o app verifica na hora,
 * sem esperar o intervalo de verificação.
 */
import { db } from './db/database';
import { maior, VERSAO, verificarAtualizacao } from './atualizacao';

export function vigiarVersaoNova() {
  let ultima = '';
  db.watch(
    `SELECT versao FROM versoes WHERE id = 'atual'`,
    [],
    {
      onResult: (r) => {
        const v = String((r.rows?._array?.[0] as { versao?: string } | undefined)?.versao ?? '');
        if (!v || v === ultima) return;
        ultima = v;
        if (maior(v, VERSAO)) verificarAtualizacao();
      },
      onError: (e) => console.warn('[versão nova]', e)
    }
  );
}
