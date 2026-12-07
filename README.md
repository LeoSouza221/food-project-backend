# Food Project — Backend

API de uma plataforma de pedidos de comida, desenvolvida como projeto de estudo com Node.js e TypeScript. O servidor usa o módulo HTTP nativo do Node.js e persiste os dados no PostgreSQL.

## Estado atual

### Implementado

- Cadastro, consulta, atualização e exclusão de usuários, com autorização por papel (`admin` e `customer`).
- Login com JWT de acesso, refresh tokens opacos e sessões persistidas; rotação e revogação de refresh tokens.
- Cadastro e gerenciamento de categorias e produtos.
- Carrinho por usuário, com adição, atualização, remoção de itens e limpeza.
- Migrações PostgreSQL versionadas, transacionais e protegidas contra execução concorrente.
- Testes unitários e testes de integração HTTP com PostgreSQL.

### Ainda não implementado

- Criação e checkout de pedidos, histórico de pedidos, pagamentos e acompanhamento de status.
- Funcionalidades operacionais e personalização de produtos planejadas para versões futuras.

## Tecnologias

- Node.js, TypeScript (ESM) e HTTP nativo.
- PostgreSQL com `pg`.
- Vitest, ESLint e Prettier.
- Docker Compose para o PostgreSQL local.

## Requisitos

- Node.js e npm.
- Docker com Docker Compose, ou uma instância PostgreSQL compatível.

## Configuração e execução

Na pasta `backend/`, instale as dependências:

```bash
npm install
```

Configure `.env` com as variáveis obrigatórias:

| Variável | Descrição |
| --- | --- |
| `DB_HOST` | Host do PostgreSQL. |
| `DB_PORT` | Porta do PostgreSQL. |
| `DB_NAME` | Nome do banco de dados. |
| `DB_USER` | Usuário do banco. |
| `DB_PASSWORD` | Senha do usuário do banco. |
| `JWT_SECRET` | Segredo JWT com pelo menos 32 bytes UTF-8. |
| `DUMMY_PASSWORD_HASH` | Hash scrypt válido usado na verificação de credenciais para usuários inexistentes. |
| `PORT` | Porta HTTP; opcional, o padrão é `3000`. |

Para executar o PostgreSQL local definido em `docker-compose.yml`:

```bash
docker compose up -d
```

O serviço publica o PostgreSQL na porta `15433` do host. Configure `DB_HOST` e `DB_PORT` para apontar para essa instância. Use credenciais próprias para ambientes que não sejam locais.

As migrações pendentes devem ser executadas antes de iniciar a API:

```bash
npm run db:migrate
npm run dev
```

O servidor expõe `GET /health` para verificação de disponibilidade. Para encerrar, use `Ctrl+C`; o servidor fecha o pool do banco durante o desligamento.

## API disponível

As rotas protegidas recebem o token de acesso no cabeçalho `Authorization: Bearer <token>`. Rotas de catálogo e carrinho também exigem autenticação.

| Método e caminho | Acesso | Descrição |
| --- | --- | --- |
| `POST /users` | Público | Cadastra um usuário cliente. |
| `GET /users` | Admin | Lista usuários. |
| `GET /users/me` | Admin ou cliente | Retorna o usuário autenticado. |
| `GET /users/:id` | Admin ou próprio usuário | Consulta um usuário. |
| `PATCH /users/:id` | Admin ou próprio usuário | Atualiza um usuário. |
| `DELETE /users/:id` | Admin | Remove um usuário. |
| `POST /auth/login` | Público | Autentica e cria uma sessão. |
| `POST /auth/refresh` | Público | Rotaciona o refresh token da sessão. |
| `POST /auth/logout` | Público | Revoga a sessão associada ao refresh token. |
| `GET /categories`, `GET /categories/:id` | Admin ou cliente | Lista ou consulta categorias. |
| `POST /categories`, `PATCH /categories/:id`, `DELETE /categories/:id` | Admin | Gerencia categorias. |
| `GET /products`, `GET /products/:id` | Admin ou cliente | Lista ou consulta produtos. |
| `POST /products`, `PATCH /products/:id`, `DELETE /products/:id` | Admin | Gerencia produtos. |
| `GET /cart` | Admin ou cliente | Consulta o carrinho do usuário autenticado. |
| `DELETE /cart` | Admin ou cliente | Esvazia o carrinho. |
| `POST /cart/items` | Admin ou cliente | Adiciona um produto ao carrinho. |
| `PATCH /cart/items/:productId` | Admin ou cliente | Atualiza a quantidade de um produto. |
| `DELETE /cart/items/:productId` | Admin ou cliente | Remove um produto do carrinho. |

As rotas de autenticação são limitadas por rate limiting. A autorização de proprietário/admin é aplicada nas operações de usuário. A API ainda não expõe rotas de pedidos ou checkout.

## Testes e qualidade

Os testes de integração usam as configurações de `.env.test` e compartilham um banco PostgreSQL de teste; configure esse arquivo para uma base separada da base de desenvolvimento.

```bash
npm run test -- --run
npm run lint
npm run format:check
```

As suítes de integração são executadas sequencialmente porque compartilham o banco de teste.

## Estrutura

```text
src/
├── app.ts
├── server.ts
├── config/
├── controllers/
├── database/
│   └── migrations/
├── errors/
├── http/
├── middlewares/
├── repositories/
├── routes/
├── services/
└── types/
tests/                 # testes de integração HTTP
```

O código segue as camadas routes → controllers → services → repositories. As rotas fazem o despacho HTTP e a autorização; controllers traduzem resultados e erros em respostas; services concentram regras de negócio; repositories acessam o banco.

## Migrações

As migrações SQL ficam em `src/database/migrations/` e são aplicadas em ordem pelo comando `npm run db:migrate`, primeiro no banco principal configurado em `.env` e depois no banco de teste configurado em `.env.test`. Também é possível executar apenas um ambiente com `npm run db:migrate:main` ou `npm run db:migrate:test`. A tabela `schema_migrations` registra os arquivos já executados em cada banco. Cada migração roda em uma transação e um advisory lock impede execução concorrente.

Não altere um arquivo de migração já aplicado: crie uma nova migração numerada para mudanças posteriores.

## Segurança e configuração

Senhas são armazenadas com scrypt. Os JWTs de acesso têm curta duração; refresh tokens são gerados com aleatoriedade criptográfica e apenas seus hashes SHA-256 são persistidos. A rotação de refresh token é atômica.

Não versionar `.env`, `.env.test` ou outras credenciais. O arquivo `.env.test` deve usar credenciais e banco separados dos usados em desenvolvimento.

## Licença

Ainda não definida.
