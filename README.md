<p align="center">
  <img src="docs/assets/banner-0xdash.jpg" alt="0xDash — OSINT Workspace" width="100%" />
</p>

# 0xDash

**0xDash** — модульная платформа и бесконечная интерактивная доска для OSINT-расследований с **21 бесплатным OSINT-провайдером (без API-ключей)**, графом связей (2D и 3D), 2D/3D гео-картами, анализом EXIF/PDF/Office метаданных, кросс-кейс корреляциями и экспортом в Markdown / PDF / STIX 2.1.

**[🇷🇺 Русский](#русский) · [🇬🇧 English](#english)**

---

## Документация (`docs/`)

| Раздел | Описание |
|---|---|
| [Архитектура системы](docs/architecture.md) | Монорепозиторий, стек технологий, контейнеры Docker, схемы потоков данных |
| [Каталог OSINT-провайдеров](docs/providers.md) | Все 24 провайдера (21 бесплатный + 3 с API-ключами) и написание своих плагинов |
| [Руководство по доске 0xDash](docs/whiteboard.md) | Управление холстом, связи, кластеры, 2D/3D карты, Pivot, граф-аналитика, экспорт |
| [Справочник REST API](docs/api-reference.md) | Все эндпоинты NestJS (`auth`, `investigations`, `entities`, `providers`, `evidence`, `activity`) |
| [Безопасность и тестирование](docs/security-and-testing.md) | JWT/2FA/RBAC, SSRF-защита, защита от zip-бомб, запуск юнит- и E2E-тестов |

---

<a id="русский"></a>
## 🇷🇺 Русский

> [!IMPORTANT]
> **Принцип работы: только публичные и бесплатные источники.** В 0xDash нет интеграций со слитыми базами паролей, платными пробив-ботами или закрытыми дампами. Все проверки запускаются **строго вручную по кнопке** — никаких скрытых автозапусков.

### Ключевые возможности
- **Бесконечная OSINT-доска**: карточки сущностей, заметки, свободное рисование, выделение рамкой (ЛКМ), групповое перетаскивание, вытягивание стрелок от 4 ручек с созданием новых связанных карточек на отпускании, Undo/Redo, мини-карта, палитра команд (`Ctrl+K`), кнопка **«Привести в порядок»** (последовательное выравнивание всех блоков).
- **21 бесплатный OSINT-провайдер без ключей**: DNS, WHOIS, RDAP, Shodan InternetDB, GeoIP/ASN, открытые порты (TCP/Nmap), VPN/Proxy/Tor/Hosting, DNSBL блеклисты, SSL/TLS-инспектор, BGP/ASN (RIPEstat), HTTP/Security Headers, скриншот сайта + Tech Stack & Reverse Analytics трекеры (`GA`/`GTM`/`Yandex Metrika`/`AdSense`/`FB Pixel`), `crt.sh`, Wayback Machine, `robots.txt`/`security.txt`/OIDC, Email Intel (MX/SPF/DMARC/Gravatar), Username OSINT, GitHub Commit Email Finder, Crypto Blockchain Explorer (**BTC / ETH / TRON / Solana** + граф контрагентов), Phone Intel (E.164), Threat Intel (`urlscan.io` + `URLhaus`).
- **Гео-аналитика и 2D/3D карты**: тёмные карточки карт с переключением `2D | 3D`, авто-спавн карты из GeoIP и EXIF GPS + **Общая гео-карта расследования** со всеми точками доски, маршрутами и калькулятором расстояния (Haversine) и времени перелёта/переезда.
- **Файловый OSINT и медиа**: drag-and-drop JPEG/PNG/PDF/DOCX/XLSX/PPTX прямо на доску → SHA-256/MD5, EXIF (камера, софт, даты, GPS → авто-карта), PDF/Office метаданные и **Reverse Image Search Launchpad** (Google Lens, Yandex Images, TinEye, Bing Visual).
- **Аналитика и экспорт**: кросс-кейс корреляции (`+N кейс`), Pivot Playbooks, поиск кратчайшего пути (BFS), подсветка хабов центральности, 3D-граф связей, снимки версий доски, массовый IOC Extractor, экспорт в **Markdown (`.md`)**, **PDF (`.html`)**, **STIX 2.1 (`.json`)**, **SVG** и **JSON**.
- **Организация и профиль**: папки и избранное в сайдбаре, переименование/удаление досок, настройки профиля, активные сессии, 2FA/TOTP и seed-фраза восстановления.

### Быстрый запуск через Docker

Требуется: **Docker Desktop** (или Docker Engine + Compose).

```bash
# 1. Создать .env из шаблона
cp .env.example .env
# Отредактируйте .env (задайте JWT_ACCESS_SECRET и JWT_REFRESH_SECRET;
# при конфликте портов укажите POSTGRES_PORT=5433, REDIS_PORT=6380, NGINX_PORT=8081)

# 2. Собрать и поднять весь стек
docker compose up -d --build
```

После запуска:
- **Веб-интерфейс 0xDash (Nginx)**: `http://localhost:8080` (или `http://localhost:${NGINX_PORT}`)
- **Next.js напрямую**: `http://localhost:3000`
- **NestJS API**: `http://localhost:4000/api/v1/health`
- **Swagger документация**: `http://localhost:8080/api/docs`

### Аккаунт по умолчанию (создаётся автоматически при первом старте)
- **Email**: `admin@osint.local`
- **Пароль**: `Admin123!osint`
*(Настраивается через `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` в `.env`; для продакшена установите `SEED_ADMIN_ENABLED=false`.)*

### Автотесты

```bash
# Юнит-тесты (23 теста: геометрия, аналитика, EXIF/PDF/Office, экспорт STIX/MD/HTML)
node --experimental-strip-types --test \
  apps/api/src/modules/evidence/file-metadata.util.test.mjs \
  apps/web/src/components/whiteboard/whiteboard-geometry.test.mjs \
  apps/web/src/components/whiteboard/whiteboard-export.test.mjs

# Сквозные E2E-тесты против работающего Docker-стека (11 сценариев)
node scripts/e2e-test.mjs
```

---

<a id="english"></a>
## 🇬🇧 English

**0xDash** is a modular OSINT investigation platform and infinite interactive whiteboard featuring **21 free zero-API-key OSINT providers**, 2D/3D graph visualization, 2D/3D dark geo maps, EXIF/PDF/Office file intelligence, cross-case correlation, and Markdown / PDF / STIX 2.1 reporting.

### Stack

| Layer | Technologies |
|---|---|
| **Frontend (`apps/web`)** | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, TanStack Query, Lucide |
| **Backend (`apps/api`)** | NestJS, TypeScript, Prisma ORM, BullMQ, Zod, Passport JWT, Swagger |
| **Shared (`packages/*`)** | `@osint/types` (shared DTOs & schemas), `@osint/plugin-sdk` (`BaseProvider`, rate-limit, retry) |
| **Infrastructure** | PostgreSQL 16, Redis 7, OpenSearch 2, Nginx, Docker Compose |

### Quickstart (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

Open `http://localhost:8080` (or your configured `NGINX_PORT`). See [`docs/architecture.md`](docs/architecture.md), [`docs/providers.md`](docs/providers.md), [`docs/whiteboard.md`](docs/whiteboard.md), [`docs/api-reference.md`](docs/api-reference.md), and [`docs/security-and-testing.md`](docs/security-and-testing.md) for complete documentation.

### Sherlock

Для необязательного поиска через Sherlock установите `sherlock-project` и задайте `SHERLOCK_EXECUTABLE` абсолютным путём к команде `sherlock` на сервере API. Без настройки провайдер отключён. Совпадение имени само по себе не подтверждает принадлежность профилей одному человеку.

Для Holehe аналогично задайте `HOLEHE_EXECUTABLE` абсолютным путём к команде `holehe`. Используйте эти проверки только при наличии разрешения на обработку адреса.
