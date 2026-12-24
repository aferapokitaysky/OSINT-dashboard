# Справочник REST API 0xDash

Базовый префикс всех эндпоинтов: `/api/v1`.  
Интерактивная OpenAPI / Swagger документация доступна по адресу `/api/docs`.

Все защищённые маршруты требуют заголовок `Authorization: Bearer <accessToken>` и проверяются через RBAC (`ADMIN`, `ANALYST`, `VIEWER`) и `AccessControlService`.

---

## Аутентификация и профиль (`/api/v1/auth`)

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| `POST` | `/auth/register` | Public | Регистрация нового пользователя |
| `POST` | `/auth/login` | Public | Вход по `email`, `password` и опциональному `totpCode` → `accessToken`, `refreshToken` |
| `POST` | `/auth/refresh` | Public | Обновление пары токенов по `refreshToken` |
| `POST` | `/auth/logout` | Auth | Отзыв текущего `refreshToken` |
| `GET` | `/auth/me` | Auth | Профиль текущего пользователя и статистика (доски, сущности, связи) |
| `PATCH` | `/auth/profile` | Auth | Обновление отображаемого имени (`displayName`) |
| `POST` | `/auth/change-password` | Auth | Смена пароля (с проверкой текущего) |
| `POST` | `/auth/seed-phrase` | Auth | Генерация 12-словной seed-фразы восстановления |
| `GET` | `/auth/sessions` | Auth | Список активных сессий (refresh-токенов) |
| `POST` | `/auth/sessions/revoke-others` | Auth | Завершение всех остальных сессий |

---

## Расследования / Доски (`/api/v1/investigations`)

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| `GET` | `/investigations` | All | Список доступных досок с счётчиками сущностей/улик |
| `POST` | `/investigations` | ADMIN, ANALYST | Создание новой доски (`title`, `description`, `tags`) |
| `GET` | `/investigations/:id` | All | Детали доски |
| `PATCH` | `/investigations/:id` | ADMIN, ANALYST | Переименование, обновление описания, тегов папок/избранного (`folder:*`, `fav`) и статуса |
| `DELETE` | `/investigations/:id` | ADMIN, ANALYST | Удаление доски |
| `GET` | `/investigations/:id/entities` | All | Список сущностей, привязанных к доске |
| `POST` | `/investigations/:id/entities` | ADMIN, ANALYST | Создание/привязка сущности (`kind`, `value`, `notes`) |
| `DELETE` | `/investigations/:id/entities/:entityId` | ADMIN, ANALYST | Отвязка сущности от доски |
| `GET` | `/investigations/:id/graph` | All | Полный граф доски: узлы (с дедуплицированными `results` и `findings` для корневых и связанных узлов), рёбра и сохранённый оверлей (`positions`, `notes`, `maps`, `manualEdges`, `clusters`, `strokes`, `snapshots`) |
| `POST` | `/investigations/:id/graph` | ADMIN, ANALYST | Сохранение состояния оверлея доски |
| `GET` | `/investigations/:id/timeline` | All | Хронология событий расследования |
| `GET` | `/investigations/:id/correlations` | All | Кросс-кейс корреляции: в каких других доступных досках встречаются сущности этой доски |
| `POST` | `/investigations/:id/pivot/:entityId` | ADMIN, ANALYST | Pivot Playbook: постановка в очередь обогащения сущности и её ближайших соседей (до 5 узлов) |

---

## Сущности и OSINT-провайдеры (`/api/v1/entities`, `/api/v1/providers`)

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| `GET` | `/entities` | All | Кросс-кейс реестр сущностей (опционально `?investigationId=`) |
| `GET` | `/entities/:id` | All | Полное досье сущности (результаты, риски, входящие/исходящие связи) |
| `POST` | `/entities/:id/enrichments` | ADMIN, ANALYST | Запуск OSINT-проверки (тело `{ providers?: string[] }` — все или выбранные провайдеры) |
| `GET` | `/providers` | All | Список всех 24 провайдеров с их статусом `enabled` и поддерживаемыми типами |

---

## Улики, файловый OSINT и аудит (`/api/v1/investigations/:id/evidence`, `/api/v1/activity`)

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| `GET` | `/investigations/:id/evidence` | All | Список загруженных улик по доске |
| `POST` | `/investigations/:id/evidence/files` | ADMIN, ANALYST | Асинхронная загрузка файла-улики в очередь `file-analysis` |
| `POST` | `/investigations/:id/file-intel` | ADMIN, ANALYST | Синхронный OSINT-анализ файла (`multipart/form-data`, до 10 МБ): SHA-256/MD5, JPEG EXIF+GPS, PNG, PDF, DOCX/XLSX/PPTX + привязка `HASH`-сущности |
| `GET` | `/activity` | All | Глобальный журнал аудита действий пользователя |
| `GET` | `/health` | Public | Проверка готовности API и подключений |
