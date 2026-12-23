# Архитектура 0xDash

## Обзор системы

**0xDash** построен как TypeScript-монорепозиторий (`pnpm workspaces`) с разделением на веб-интерфейс, API-сервер с очередями фонового обогащения, общие пакеты типов/SDK и инфраструктурный слой в Docker Compose.

```mermaid
flowchart LR
  User["Аналитик (Браузер)"] --> Nginx["Nginx Reverse Proxy (:8080 / :8081)"]
  Nginx -->|"/"| Web["Next.js 14 Frontend (:3000)"]
  Nginx -->|"/api/*"| Api["NestJS API (:4000)"]
  Api --> PG["PostgreSQL 16 (Prisma)"]
  Api --> Redis["Redis 7 (BullMQ Queues)"]
  Api --> OS["OpenSearch 2"]
  Redis --> Worker["Enrichment & File Workers"]
  Worker --> Providers["24 OSINT Providers (Public APIs / DNS / TLS / TCP)"]
```

## Структура монорепозитория

```text
.
├── apps/
│   ├── api/                        # NestJS Backend
│   │   ├── prisma/                 # Схема БД и миграции Prisma
│   │   └── src/
│   │       ├── common/             # RBAC Guards, AccessControlService, Zod pipes
│   │       └── modules/
│   │           ├── auth/           # JWT, Refresh-токены, 2FA/TOTP, профиль, сессии, seed-фраза
│   │           ├── investigations/ # Доски, сущности, граф, таймлайн, корреляции, Pivot Playbooks
│   │           ├── entities/       # Кросс-кейс реестр сущностей и досье
│   │           ├── providers/      # Реестр 24 OSINT-провайдеров и BullMQ воркер
│   │           ├── evidence/       # Загрузка улик и синхронный EXIF/PDF/Office анализатор
│   │           ├── activity/       # Журнал аудита действий пользователей
│   │           └── health/         # Healthcheck эндпоинты
│   └── web/                        # Next.js 14 App Router Frontend
│       └── src/
│           ├── app/                # Страницы (/, /investigations, /investigations/[id], /intelligence, /entities, /import, /logs, /settings, /login)
│           ├── components/
│           │   ├── dashboard/      # Сайдбар, папки/избранное, карточки досок, модалка настроек
│           │   ├── whiteboard/     # Бесконечный холст, геометрия, 2D/3D карты, 3D граф, экспорт
│           │   └── ui/             # Базовые UI-примитивы (GlassSelect, кнопки, карточки)
│           └── lib/                # API-клиент, автодетектор типов IOC, утилиты папок
├── packages/
│   ├── types/                      # Общие TypeScript-типы и Zod-схемы (@osint/types)
│   └── plugin-sdk/                 # Базовый класс BaseProvider (@osint/plugin-sdk)
├── docs/                           # Подробная документация модулей
├── nginx/                          # Конфигурация reverse-proxy
├── scripts/                        # Сквозные E2E-тесты (e2e-test.mjs)
└── docker-compose.yml              # Полный стек контейнеров
```

## Инфраструктурные сервисы (`docker-compose.yml`)

| Сервис | Образ | Внутренний порт | Порт на хосте (по умолчанию) | Назначение |
|---|---|---|---|---|
| `nginx` | `nginx:1.27-alpine` | `80` | `${NGINX_PORT:-8080}` | Единая точка входа, проксирование `/` → `web` и `/api/` → `api` |
| `web` | `osint-web` (Node 20) | `3000` | `3000` | Next.js 14 standalone SSR/CSR фронтенд |
| `api` | `osint-api` (Node 20) | `4000` | `4000` | NestJS API + встроенные BullMQ воркеры |
| `postgres` | `postgres:16-alpine` | `5432` | `${POSTGRES_PORT:-5432}` | Основная реляционная БД (пользователи, доски, сущности, графы, результаты) |
| `redis` | `redis:7-alpine` | `6379` | `${REDIS_PORT:-6379}` | Брокер очередей BullMQ (`enrichment`, `file-analysis`) |
| `opensearch` | `opensearch:2.17.1` | `9200` | `9200` | Полнотекстовая индексация и поиск |

## Жизненный цикл OSINT-проверки

1. Аналитик вручную нажимает **«Проверить»**, **«Pivot»** или выбирает конкретный провайдер в ПКМ на карточке.
2. `POST /api/v1/entities/:id/enrichments` проверяет права доступа и ставит задачу в очередь Redis/BullMQ (`enrichment`).
3. `EnrichmentProcessor` выбирает подходящие активные провайдеры из `ProviderRegistry` (все или только запрошенные).
4. Каждый провайдер выполняет запрос через `BaseProvider.run()`, возвращая `data`, `relatedEntities` и `riskSignals`.
5. Воркер сохраняет `ProviderResult`, создаёт `Finding` для сигналов риска и апсертит связанные сущности + `EntityRelation`.
6. `GET /api/v1/investigations/:id/graph` возвращает дедуплицированные (последний результат на провайдер) результаты для корневых **и связанных** узлов, а доска 0xDash автоматически строит карточки результатов и 2D/3D гео-карты.
