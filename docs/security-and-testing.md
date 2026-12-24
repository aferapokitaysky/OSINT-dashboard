# Безопасность и тестирование 0xDash

## Модель безопасности

### 1. Аутентификация и контроль доступа (RBAC)
- **JWT + Refresh Token Rotation**: короткоживущие access-токены + хранимые refresh-токены с возможностью просмотра и отзыва активных сессий.
- **2FA / TOTP**: поддержка двухфакторной аутентификации и генерации seed-фразы восстановления.
- **RBAC + Row-Level Access Control**: роли `ADMIN`, `ANALYST`, `VIEWER` проверяются через `RolesGuard`, а доступ к каждой доске, сущности, улике и кросс-кейс корреляциям фильтруется через `AccessControlService` (аналитик никогда не увидит чужие закрытые расследования).

### 2. Защита от SSRF в активных сетевых провайдерах
Все провайдеры, выполняющие прямые сетевые подключения к целевым хостам (`http-headers`, `ssl-cert`, `port-scan`, `web-tech-trackers`, `well-known-recon`), реализуют многоуровневую SSRF-защиту:
- Разрешены только схемы `http:` и `https:`.
- Блокируются `localhost`, `.local`, `.internal` и одноуровневые внутренние Docker-имена (`postgres`, `redis`, `opensearch`, `api`, `web`, `nginx`).
- Выполняется предварительный DNS-резолвинг (`dns.promises.lookup(..., { all: true })`) с блокировкой:
  - Loopback (`127.0.0.0/8`, `::1`),
  - RFC1918 приватных сетей (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`),
  - Link-local и cloud metadata (`169.254.0.0/16`, `fe80::/10`),
  - CGNAT (`100.64.0.0/10`), ULA (`fc00::/7`) и `0.0.0.0` / `::`.
- HTTP-редиректы обрабатываются вручную (`redirect: 'manual'`, максимум 3 хопа) с повторной SSRF-проверкой каждого `Location`.
- Все сетевые вызовы ограничены строгими таймаутами (`AbortSignal.timeout` / `socket.setTimeout`).

### 3. Безопасная обработка файлов и экспортов
- **Защита от zip-бомб**: при разборе `docProps/core.xml` в Office-документах (`file-metadata.util.ts`) проверяются размеры сжатых/несжатых данных и задаётся жёсткий лимит `maxOutputLength: 524_288` (512 КБ) в `inflateRawSync`; общий размер загружаемого файла ограничен 10 МБ.
- **Защита от XSS при экспорте HTML/PDF**: все пользовательские строки (название доски, индикаторы, заметки) экранируются через `escapeHtml` и открываются в изолированном Blob URL с `noopener,noreferrer`.
- **Защита от DoS при Pivot Playbook**: автоматический каскад обогащения ограничен максимум 5 узлами за один запуск.

---

## Автоматическое тестирование

### Юнит-тесты (23 теста, Node native test runner)
Не требуют запущенного Docker — выполняются за ~150 мс:

```bash
node --experimental-strip-types --test \
  apps/api/src/modules/evidence/file-metadata.util.test.mjs \
  apps/web/src/components/whiteboard/whiteboard-geometry.test.mjs \
  apps/web/src/components/whiteboard/whiteboard-export.test.mjs
```

Покрывают:
- Разбор JPEG EXIF + GPS-координат, PDF Info dictionary и Office DOCX `docProps/core.xml`.
- Геометрию карточек, 4 ручек, кривых Безье, выделения рамкой и дедупликации рёбер.
- Извлечение IOC из текста, OSINT Query Builder, граф-аналитику (BFS кратчайший путь, центральность хабов, радиальная/кластерная/Tidy раскладки), расчёт расстояния Haversine и времени в пути.
- Генерацию Markdown-отчёта, STIX 2.1 бандла и XSS-экранирование HTML-отчёта.

### Сквозные E2E-тесты (`scripts/e2e-test.mjs`, 11 сценариев)
Проверяют живой стек через Nginx (`http://localhost:8081`):

```bash
node scripts/e2e-test.mjs
```

Проверяемые шаги: healthcheck API → авторизация → создание доски → привязка сущностей → запуск обогащения → сохранение/перезагрузка полного состояния доски → проверка `evidence`/`timeline`/`activity`/`providers` → обновление папок/избранного (`PATCH`) → SSR-маршруты через Nginx → профиль/сессии/seed-фраза → удаление тестовой доски.
