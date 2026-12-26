# Aragon Mail | Plunk com Resend

Este fork usa um domínio de envio previamente verificado na Resend por instalação. Destina-se a uma equipe privada. Para acompanhar o Plunk, mantenha o remoto upstream separado do origin.

## Configuração

1. Use PostgreSQL e Redis dedicados. Aplique as migrações de packages/db antes de iniciar a API e o worker. Use a mesma versão do código nos dois serviços. O Compose local usa a imagem construída a partir deste fork.
2. Configure EMAIL_PROVIDER=resend, RESEND_DOMAIN_ID, RESEND_API_KEY e RESEND_WEBHOOK_SECRET em um gerenciador de segredos. A chave precisa consultar o domínio e enviar emails. Use um ambiente isolado na Resend. Nunca envie estas variáveis ao frontend.
3. Cadastre o webhook HTTPS da API no caminho /webhooks/resend. Selecione email.delivered, email.opened, email.clicked, email.bounced, email.complained, email.suppressed e email.failed. O endpoint precisa receber o corpo original e os cabeçalhos Svix.
4. Crie o administrador com acesso restrito à rede privada antes de expor qualquer rota de cadastro. DISABLE_SIGNUPS=true é o padrão. Adicione ao projeto apenas o domínio configurado na Resend. Administre DNS e rastreamento de aberturas e cliques na Resend. O controle por mensagem do SES fica indisponível.
5. Configure EMAIL_RATE_LIMIT_PER_SECOND conforme o limite da conta e o uso de outros apps. O padrão inicial para Resend é um envio por segundo. Monitore erros, eventos rejeitados e retornos 429. Falhas de envio usam o fluxo de falha do Plunk, sem fallback para SES.

## Validação

Use bancos locais descartáveis para os testes. O comando pnpm exec vitest run ResendProvider.test usa a API simulada do provedor com PostgreSQL e Redis reais. O teste cobre a fila, o ID retornado pelo provedor, a assinatura e a repetição de webhooks, entrega, abertura, clique, devoluções e reclamações. Os testes de campanha sem registro de email recebem a tag preview e ficam fora das métricas.

Antes de ativar automações, confirme a entrega em caixa controlada, o link de descadastro e a correlação de eventos com a conta real. A conexão com pedidos da Shopify e a atribuição de receita não fazem parte deste adaptador.

## Produção na Railway e Vercel

Use Dockerfile.railway para API e worker. A API executa as migrações e deploy/bootstrap.mjs antes da inicialização. OWNER_EMAIL e OWNER_PASSWORD_HASH são usados apenas no banco vazio. Nenhuma senha em texto puro vai para o servidor. Mantenha DISABLE_SIGNUPS=true. A UI usa o caminho /api/plunk no mesmo domínio do painel e ARAGON_API_ORIGIN aponta para o serviço HTTPS da API. O webhook chega diretamente à API.

Para usar uma chave de envio restrita ao domínio, confirme os registros no painel da Resend antes de configurar RESEND_SCOPED_DOMAIN. O nome deve ser exatamente o domínio autorizado na chave. Esse modo dispensa acesso de administrador ao provedor. Acompanhe a verificação do DNS na Resend, pois a chave de envio não pode consultá-la. RESEND_TRACKING deve refletir a configuração efetiva do domínio.
