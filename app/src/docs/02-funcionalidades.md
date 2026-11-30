# Funcionalidades

## Estoque

- Produtos com nome, código (SKU) e unidade; exclusão lógica (vai para a Lixeira).
- Movimentos de entrada e saída; o valor nunca é editado. Excluir um movimento tira do saldo em todos os aparelhos.
- Excluir um produto exclui junto os movimentos ativos dele; ao restaurar, você escolhe quais voltam.

## Sincronização

- Cada gravação entra numa fila local e é enviada quando há conexão com o servidor.
- **Histórico de sincronização** (tela Sincronização): cada envio (quantas alterações, quantas recusadas, bytes) e cada recebimento (bytes), com o total do dia. Os eventos também vão para o servidor e aparecem em **Auditoria › Sincronizações**, de todos os aparelhos.
- **Descoberta automática do servidor**: ao abrir sem servidor e depois de 3 pings sem resposta (no máximo a cada 2 min), o app procura na rede. Ordem: servidores já usados, a sub-rede do aparelho (com o APK v33+, que informa o IP), as sub-redes desses servidores e, sem o IP, sub-redes comuns. Portas 8090 e 80, endereço `/api/descoberta`. Botão **Procurar servidor na rede** em Editar servidor.

## Conexão (cartão na Sincronização)

- **Mini cards**: valor atual e média do período de Servidor (ping), Internet (ping ao GitHub), Download e Upload (bytes por segundo trafegados pelo app; total do período ao lado).
- **Gráfico**: faixas Ping (servidor e internet) e Dados (download e upload), no mesmo eixo de tempo.
- **Período**: seletor Minuto, Hora, Dia, Semana, Mês.
- **Zoom**: pinça ou roda do mouse amplia no ponto; arrastar desliza no tempo; toque duplo (ou "Ampliado ✕") volta. A resolução acompanha: por segundo (15 min), por minuto (24 h) ou por hora (31 dias).
- **Engrenagem**: tipo (linha, barras, blocos quadrados), intervalo do ping do servidor (padrão 5 s) e da internet (padrão 15 s).

## Auditoria

- **Alterações**: trilha do servidor (quem criou, editou, excluiu, restaurou), com os **bytes modificados** em cada uma.
- **Sincronizações**: histórico de envios e recebimentos de todos os aparelhos, com totais.
- **Lixeira**: itens excluídos, com restauração (funciona offline).
- **Tabelas**: o banco local deste aparelho, linha a linha.
- **Dados**: volume **registrado** (linhas e tamanho por tabela, fila de envio) e **trafegado** (hoje, 7 e 30 dias, desde o início da contagem e por dia).

## Atualizações

- O app consulta primeiro o **servidor local**; se ele tiver uma versão mais nova, assinada, atualiza por ele. Senão, consulta o GitHub.
- Baixa sozinho (por padrão só no Wi-Fi), confere o SHA-256 e aplica quando você não está digitando.
- Versões que exigem APK: o app baixa o APK (servidor local primeiro) e abre a instalação; o Android pede a confirmação.
