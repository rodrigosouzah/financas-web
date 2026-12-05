# Assistente local e ponte de relatos

O modo Local é determinístico: português normalizado, regras de intenção, perguntas pelos campos faltantes e cálculos canônicos do aplicativo. Não chama um modelo e não é um LLM executado offline. A nuvem continua sendo necessária para autenticação, perfil, proposta assinada e log. A opção de IA externa é explícita e restrita aos privilégios existentes.

Usuários aprovados podem consultar e criar registros pelo modo local. Ele não modifica registros existentes nem confirma pagamentos por texto. Pedidos fora da cobertura não são enviados automaticamente à OpenAI. Relatos só são gravados por ação do usuário, sem copiar o restante do perfil. O administrador pode ler o log paginado, resolver relatos e selecionar até dez para pedir correção.

Somente o proprietário inicial pode gerar um ticket de encaminhamento. Ele expira em dois minutos e só pode ser consumido uma vez. A ponte escuta exclusivamente em loopback, exige a origem HTTPS exata do app, troca o ticket no servidor e executa somente `codex queue` com argumentos fixos e o JSON dos relatos. Não recebe comandos arbitrários. Não guarda API keys nem mensagens em arquivos. O log da nuvem é preservado quando o encaminhamento falha.

No Mac do administrador:

```sh
python3 scripts/local-assistant/mac-bridge.py
```

Mantenha esse processo em execução. O navegador pode solicitar acesso à rede local. Se o navegador bloquear HTTPS→loopback, o relato continua no painel; não desative proteções do navegador. O código de ponte é específico do chat configurado e não é instalado nos Macs dos usuários.

The owner button opens a Mac handoff page in a new tab. It loads from loopback as a top-level page and submits the two-minute ticket back to the same loopback origin. The fragment holding the ticket is cleared before submission. The result page distinguishes Codex queue acceptance from failed or expired delivery.
