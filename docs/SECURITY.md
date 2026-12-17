# Security review (этап 7–8)

Дата: 2026-12-16. Область: аутентификация и сессии, RBAC и иерархия, баны, канальные overrides, границы API, rate limit, загрузки файлов и SSRF, мини-приложения в sandbox-iframe, заголовки/CSP, секреты, аудит, резервное копирование, контейнеры.

## Матрица контроля

| Область             | Контроль                                                                                                                                                                            | Статус |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Аутентификация      | Better Auth: httpOnly/Secure/SameSite cookie, серверные сессии, список и отзыв сессий; username + пароль                                                                            | ок     |
| Регистрация         | Только по инвайту (database hook + `x-pear-invite-code`), `POST /api/register` с Redis rate limit 10/мин по IP                                                                      | ок     |
| Бан                 | `User.bannedAt` отклоняет сессии в Better Auth hooks и tRPC-контексте; `members.ban` удаляет сессии, пишет аудит и публикует `member:banned`; realtime разрывает сокеты             | ок     |
| RBAC                | permission engine по 14 правам; иерархия `position`; владелец неприкосновенен; `canModerateMember` запрещает бан/кик равного или высшего; роль владельца нельзя ограничить override | ок     |
| Канальные overrides | `resolveChannelPermissions`: deny приоритетнее allow; владелец workspace игнорирует overrides; применяются к send/attach/mention/pin/manage                                         | ок     |
| Границы API         | Zod на всех входах tRPC/REST, `superjson`; `protectedProcedure` требует сессию и membership; ошибки не раскрывают стек                                                              | ок     |
| Инъекции / XSS      | Сырой HTML не рендерится; AST сообщений типизирован; серверные запросы к БД через Prisma; FTS-запрос через параметризованный `$queryRaw`/Prisma                                     | ок     |
| Rate limit          | Redis fixed-window для register/send/search/upload/openDm; slowmode канала; fail-open при сбое Redis с логированием                                                                 | ок     |
| Загрузки            | Presigned upload, allowlist MIME + magic bytes (`file-type`), проверка размеров, случайные ключи, перекодирование изображений (sharp), `Content-Disposition: attachment` для файлов | ок     |
| SSRF link previews  | Только http(s), блокировка приватных IP и localhost с повторной проверкой DNS и редиректов, таймауты и лимит размера, картинки проксируются через защищённый маршрут                | ок     |
| Realtime            | HMAC-токен с TTL 120 с, CORS только `APP_URL`, комнаты проверяются; запрет на подключение забаненных                                                                                | ок     |
| Заголовки           | CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP в `next.config.ts` и Caddyfile                                          | ок     |
| Секреты             | Только env; `.env*` в `.gitignore` (кроме примеров), `.dockerignore`; клиент видит только `NEXT_PUBLIC_*`; prod Compose требует пароли и секреты из `.env.production`               | ок     |
| Аудит               | Действия админов и участников пишутся в `AuditLog` в той же транзакции, что и изменение; просмотр только с `view_audit_log`                                                         | ок     |
| Резервные копии     | `pg_dump -Fc` + tar MinIO, retention, restore требует `CONFIRM=restore`; рекомендации по offsite и тестовому восстановлению в RUNBOOK                                               | ок     |
| Контейнеры          | Web-образ работает от непривилегированного пользователя; наружу публикуются только Caddy; внутренние сервисы без портов на хост                                                     | ок     |
| Мини-приложения     | `iframe sandbox="allow-scripts"` + `srcDoc` (opaque origin), без cookie/сети/DOM; scopes проверяются на сервере, вызовы идут от имени пользователя, `apps.invoke` с rate limit      | ок     |

## Что усилено на этапе 7

1. **Redis rate limiter** (`apps/web/src/server/rate-limit.ts`) подключён к отправке сообщений, поиску, созданию загрузок, открытию DM и регистрации.
2. **Баны** отзывают сессии и принудительно отключают активные Socket.IO-сессии через `member:banned`. Клиент перенаправляется на `/login`.
3. **Channel overrides** впервые подключены к проверкам прав и UI; deny не может быть обойдён allow другой роли.
4. **Security-заголовки и CSP** добавлены в Next.js и Caddy; Caddy также ограничивает размер тела запроса 300 МБ.
5. **Prod Compose** не содержит дефолтных паролей для обязательных секретов (`POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, `DOMAIN`, `MEDIA_DOMAIN`), образ web — non-root, добавлены healthcheck'и и regular backup.

## Что усилено на этапе 8

1. **Sandbox мини-приложений**: документы не публикуются по URL, рендерятся через `srcdoc` в iframe с `sandbox="allow-scripts"`. Opaque origin отрезает cookie, `localStorage` и DOM терминала, а сеть не даёт полезного доступа без сессии и CORS.
2. **Capability-модель**: SDK не получает токенов. Хост проверяет `event.source`, Zod-схему запроса и scopes установки; сервер исполняет вызовы от имени текущего пользователя, повторяя его ограничения по чатам.
3. **Ограниченное хранилище**: 100 ключей, 16 КБ на значение, 64 КБ суммарно, безопасные имена ключей; переполнение и несериализуемые значения отклоняются до записи.
4. **Управление и аудит**: установка/удаление/выключение требуют `manage_apps` и пишутся в `AuditLog` (`mini_app.*`); `apps.invoke` ограничен 120 запросами в минуту на пользователя.

## Остаточные риски и рекомендации

- CSP содержит `'unsafe-inline'` для Next.js inline bootstrap-скриптов/стилей. Для более строгой политики нужны nonce и middleware; это не блокирует MVP-1.
- E2EE отсутствует осознанно: сервер видит контент сообщений и медиа. Если нужна E2EE — отдельный этап с управлением ключами.
- Антивирусная проверка загрузок (ClamAV) не подключена; текущий барьер — allowlist MIME, magic bytes, перекодирование изображений и выдача файлов через `Content-Disposition`.
- Rate limiter fail-open при недоступности Redis: это осознанный компромисс доступности; при необходимости можно переключить на fail-closed для чувствительных маршрутов.
- Резервные копии по умолчанию локальны (volume). Offsite-копирование и шифрование нужно настроить на хосте (см. RUNBOOK).
- Структурированное JSON-логирование (pino) и централизованный сбор логов не добавлены как зависимость; рекомендуется подключить на уровне хоста (Vector/Loki/journald).
- Ограничение размера/квот медиа на уровне MinIO (retention, lifecycle rules) стоит настроить административно при росте объёмов.
