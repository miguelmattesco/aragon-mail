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

Antes de ativar automações, confirme a entrega em caixa controlada, o link de descadastro e a correlação de eventos com a conta real.

## Produção na Railway e Vercel

Use Dockerfile.railway para API e worker. A API executa as migrações e deploy/bootstrap.mjs antes da inicialização. OWNER_EMAIL e OWNER_PASSWORD_HASH são usados apenas no banco vazio. Nenhuma senha em texto puro vai para o servidor. Mantenha DISABLE_SIGNUPS=true. A UI usa o caminho /api/plunk no mesmo domínio do painel e ARAGON_API_ORIGIN aponta para o serviço HTTPS da API. O webhook chega diretamente à API.

Para usar uma chave de envio restrita ao domínio, confirme os registros no painel da Resend antes de configurar RESEND_SCOPED_DOMAIN. O nome deve ser exatamente o domínio autorizado na chave. Esse modo dispensa acesso de administrador ao provedor. Acompanhe a verificação do DNS na Resend, pois a chave de envio não pode consultá-la. RESEND_TRACKING deve refletir a configuração efetiva do domínio.

## Shopify e receita em euros

Aplique a migração do banco antes de iniciar o worker. Configure SHOPIFY_PROJECT_ID e SHOPIFY_LINK_HOSTS (hosts HTTPS exatos separados por vírgulas) na API e no worker. Configure apenas no worker SHOPIFY_SHOP (domínio myshopify.com), SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET e SHOPIFY_MATCH_SECRET (segredo aleatório estável, exclusivo para comparar o destinatário com o comprador). A integração usa a concessão client credentials de um app da loja com leitura de pedidos. Não envie essas variáveis ao painel.

O worker lê os pedidos da Admin API ao iniciar e a cada cinco minutos. A carga inicial e a reconciliação diária cobrem até 60 dias. As demais consultas repetem os últimos 15 minutos do intervalo anterior. O saldo de cada pedido é substituído pelo valor acumulado na Shopify. Estornos de pedidos fora do alcance da API exigem reconciliação separada. O contador de abandonos é uma fotografia dos checkouts abertos e ainda não recuperados. Não há importação de assinantes.

Em Analytics → Revenue, a receita considera pagamentos de pedidos pagos ou reembolsados em EUR, menos os reembolsos, na data de criação do pedido. Exclui testes e cancelamentos. A atribuição usa o último clique elegível do mesmo endereço normalizado nas 168 horas anteriores ao pedido, antes de filtrar por origem. Só links de marketing com tracking permitido e destino autorizado passam pelo redirecionador. Os registros de links e cliques dependem do histórico de mensagens. Excluir a mensagem remove esses registros. Scanners que simulam navegação podem gerar cliques. Atribuição não mede vendas incrementais.

A rota autenticada GET /analytics/revenue usa as mesmas permissões e os mesmos filtros da aba Analytics. Os valores monetários da resposta estão em centavos. Uma sincronização com mais de 15 minutos aparece como atrasada. Para validar localmente, execute pnpm exec vitest run Shopify.test com PostgreSQL e Redis de teste.

## Recuperação de checkout

O worker usa read_customers e read_orders, além de SHOPIFY_RECOVERY_WORKFLOW_ID e SHOPIFY_RECOVERY_PRODUCT_ID (GID da Shopify). O fluxo de marketing é do tipo MANUAL, iniciado internamente pela fila Shopify. Configure reentrada com intervalo por contato de sete dias e coloque a primeira espera antes do primeiro envio. Os botões nos templates usam `{{event.recoveryUrl}}`. Para trocar de provedor, confira a automação nativa antes de ligar o fluxo no painel.

O worker verifica somente checkouts criados após a última atualização do fluxo e nas últimas três horas, abertos, sem recuperação ou mensagem registrada pela Shopify. Exige idioma alemão, presença do produto configurado no carrinho (mesmo em carrinhos com múltiplos itens) e link de recuperação da loja, aceitando clientes de checkout mesmo sem marketing opt-in (`NOT_SUBSCRIBED`/`PENDING`), mas bloqueando explicitamente qualquer opt-out da Shopify (`UNSUBSCRIBED`, `REDACTED`, `INVALID`). Envia ao contexto do fluxo a saudação personalizada (`greeting`/`subjectPrefix`), o resumo do kit (`cartSummary`) e o link com frete grátis (`freeShippingUrl`, cupom `VERSANDFREI`), com janela máxima de envio de 96 horas para cobrir a cadência completa de 30m a 72h. Um descadastro local nunca é revertido. A cada envio, o worker confere novamente o checkout, o destinatário, a URL, o status de opt-out e a ausência de pedido posterior. Em caso de falha na consulta não envia. Desabilitar o fluxo impede novos disparos e interrompe execuções pendentes na etapa seguinte. Não exporte o contexto das execuções, pois contém o link individual do checkout.
