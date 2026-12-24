# Каталог OSINT-провайдеров 0xDash

В **0xDash** зарегистрировано **33 OSINT-провайдера**: **30 работают сразу из коробки без API-ключей** и **3 дополнительных** активируются при указании бесплатных ключей в `.env`.

## Бесплатные провайдеры (без API-ключей — 30 шт.)

| ID провайдера | Название | Поддерживаемые типы | Источник / механизм | Что возвращает |
|---|---|---|---|---|
| `dns` | DNS Records | `DOMAIN` | Node DNS (`A`, `AAAA`, `MX`, `NS`, `TXT`) | IP-адреса (связанные `IP`), почтовые серверы, NS, TXT |
| `whois` | WHOIS Lookup | `DOMAIN`, `IP` | TCP/RDAP WHOIS | Регистратор, владелец, диапазоны, контакты |
| `rdap-whois` | RDAP Deep WHOIS (JSON) | `DOMAIN`, `IP` | `rdap.org` | Даты регистрации/истечения, статусы, NS, регистратор (`COMPANY`), email (`EMAIL`) |
| `shodan` | Shodan InternetDB | `IP` | `internetdb.shodan.io` (бесплатно) | Открытые порты, хостнеймы, CPE, CVE-уязвимости, теги |
| `ip-geo` | GeoIP / ASN Location | `IP` | `ipwho.is` | Страна, город, `latitude`/`longitude` (**авто-карта 2D/3D**), ISP, ASN (`ASN`), организация (`COMPANY`) |
| `bgp-asn` | BGP / ASN & Prefix Recon | `IP` | `stat.ripe.net` (RIPEstat) | ASN, анонсируемый префикс, подсети, владелец (`COMPANY`), abuse-контакты (`EMAIL`) |
| `port-scan` | Открытые порты (Nmap / TCP) | `IP`, `DOMAIN` | Прямой TCP connect (21 топ-порт, SSRF-guard) | Открытые порты и сервисы (SSH, HTTP/S, RDP, SMB, MySQL, PG, Redis) + риск-сигналы |
| `vpn-proxy-tor` | VPN, прокси, Tor, хостинг | `IP` | `ip-api.com` + `dnsel.torproject.org` | Флаги `is_tor_exit`, `is_vpn_or_proxy`, `is_hosting`, `is_mobile`, PTR, ISP |
| `dnsbl-blacklist` | DNSBL / RBL Блеклисты | `IP` | 8 публичных DNSBL зон | Проверка IP в Spamhaus ZEN, Barracuda, SpamCop, SORBS, UCEPROTECT, CBL, PSBL, NixSpam |
| `ssl-cert` | SSL/TLS Certificate Inspector | `DOMAIN`, `IP`, `URL` | Прямой TLS handshake (SSRF-guard) | SAN-домены (связанные `DOMAIN`), издатель, срок действия, SHA-256 отпечаток, самоподписанный/просроченный |
| `http-headers` | HTTP & Security Headers | `DOMAIN`, `URL` | Прямой HTTP GET (SSRF-guard, ручные редиректы) | HTTP-статус, `Title`, `Server`, `X-Powered-By`, наличие `HSTS`/`CSP`/`XFO`/`XCTO` |
| `web-tech-trackers` | Скриншот + Tech Stack & Трекеры | `DOMAIN`, `URL` | HTML-анализ (SSRF-guard) + Microlink screenshot | **Скриншот сайта**, стек технологий (Cloudflare, Nginx, Next.js, WP и др.), **Reverse Analytics ID** (`UA-`, `G-`, `GTM-`, `YM-`, `ca-pub-`, `FB-` как связанные узлы) |
| `crtsh` | Certificate Transparency | `DOMAIN` | `crt.sh` JSON API | Исторические поддомены из логов CT (связанные `DOMAIN`) |
| `wayback` | Wayback Machine | `DOMAIN`, `URL` | `web.archive.org` CDX API | Первая/последняя дата архивации, число снимков, примеры URL |
| `well-known-recon` | robots.txt / security.txt / OIDC | `DOMAIN`, `URL` | Пассивный HTTP GET (SSRF-guard) | Запрещённые пути `robots.txt`, URL из `sitemap.xml`, контакты `security.txt` (`EMAIL`), OIDC issuer |
| `threat-intel` | Public Threat Intel | `DOMAIN`, `IP`, `URL`, `HASH` | `urlscan.io` + `abuse.ch` URLhaus | Малварь/фишинг совпадения, **скриншот urlscan**, сервер, ASN |
| `email-intel` | Email Infrastructure & Pivot | `EMAIL` | DNS MX/TXT + Gravatar + GitHub | MX, SPF, DMARC, disposable, Gravatar (имя, локация, соцсети), **Email → Username pivot** |
| `username-osint` | Username SOCMINT Scanner (25+ платформ) | `USERNAME` | 25 публичных API и верифицированных профилей | GitHub, GitLab, Telegram, Reddit, Bluesky, Keybase, HackerNews, DockerHub, npm, PyPI, Codeberg, Bitbucket, Codeforces, Chess.com, Lichess, Steam, Habr, Mastodon, TryHackMe, HackerOne, Medium, Linktree, Gravatar, VK, Dev.to |
| `github-email-leak` | GitHub Commit Email Finder | `USERNAME` | `api.github.com` (профиль + public PushEvents) | Репозитории, имена авторов и **публичные email из коммитов** (связанные `EMAIL`) |
| `crypto-blockchain` | Crypto Explorer (BTC/ETH/TRON/SOL) | `CRYPTO_WALLET` | Blockstream, Ethplorer, TronScan, Solana RPC | Баланс, число транзакций, токены, **граф контрагентов** (связанные `CRYPTO_WALLET`) |
| `phone-intel` | Phone Number OSINT | `PHONE` | Офлайн ITU E.164 парсер | Нормализация E.164, страна/регион, прямые ссылки Telegram / WhatsApp / Viber |
| `favicon-hash` | Favicon Hash (`mmh3` / Shodan) | `DOMAIN`, `URL` | Прямой fetch + MurmurHash3 (SSRF-guard) | `http.favicon.hash:<mmh3>`, SHA-256 (`HASH`) и поиск клонов/фишинга |
| `typosquat-dnstwist` | Typosquatting / Двойники (dnstwist) | `DOMAIN` | DNS-пермутации и TLD-свопы | Активные фишинговые двойники домена (связанные `DOMAIN`) |
| `reverse-ip-otx` | Reverse IP & AlienVault OTX | `IP`, `DOMAIN` | HackerTarget + OTX API | Соседние сайты на том же IP (`DOMAIN`), passive DNS, threat pulses |
| `js-endpoint-miner` | JS Bundle & API / Cloud Miner | `DOMAIN`, `URL` | Пассивный парсинг HTML + JS (SSRF-guard) | `/api/` роуты, S3/GCS/Azure бакеты (`URL`), Telegram-ссылки, email (`EMAIL`) |
| `malwarebazaar-threatfox` | MalwareBazaar & ThreatFox | `HASH`, `IP`, `DOMAIN`, `URL` | `abuse.ch` public APIs | Подтверждённые образцы малвари, C2-серверы, теги, семейства угроз |
| `telegram-public` | Telegram Public Channel Parser | `USERNAME` | `t.me/s/<handle>` | Название, описание, подписчики, аватар, `@упоминания`, ссылки и криптокошельки из постов |
| `gleif-company` | GLEIF LEI Реестр юрлиц | `COMPANY` | `api.gleif.org` v1 | LEI-код, юрисдикция, юридический адрес, статус, регистрационный номер |
| `pgp-keyserver` | PGP Keyserver Lookup | `EMAIL`, `USERNAME` | Ubuntu HKP Keyserver | Отпечатки PGP-ключей и все привязанные UID email-адреса (`EMAIL`) |
| `ens-resolver` | ENS / Web3 Name Resolver | `DOMAIN`, `CRYPTO_WALLET` | `api.ensideas.com` | Резолв `*.eth` ↔ `0x...` + аватар Web3-профиля |

## Дополнительные провайдеры (по API-ключу в `.env` — 3 шт.)

| ID | Переменная `.env` | Поддерживаемые типы | Назначение |
|---|---|---|---|
| `hibp` | `HIBP_API_KEY` | `EMAIL` | Have I Been Pwned (уведомления о публичных утечках) |
| `virustotal` | `VIRUSTOTAL_API_KEY` | `DOMAIN`, `IP`, `URL`, `HASH` | Репутация и детекты VirusTotal |
| `abuseipdb` | `ABUSEIPDB_API_KEY` | `IP` | Оценка злоупотреблений AbuseIPDB |

## Как добавить свой провайдер

1. Создайте файл `apps/api/src/modules/providers/integrations/<name>.provider.ts`, унаследовавшись от `BaseProvider` из `@osint/plugin-sdk`.
2. Опишите `readonly meta: ProviderMetadata` (`name`, `displayName`, `supports`, `requiresApiKey`).
3. Реализуйте `protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>>` (возвращайте `data`, при необходимости `relatedEntities` и `riskSignals`).
4. Зарегистрируйте экземпляр в `apps/api/src/modules/providers/provider.registry.ts` — провайдер автоматически появится в API, на странице «Провайдеры» и в контекстном меню ПКМ на доске 0xDash.
