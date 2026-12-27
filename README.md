# Northstar — зимний адвент для команды больницы

Публичный репозиторий проекта адвент-календаря на 14 дней: **28 декабря 2026 — 10 января 2027**.

## Backend уже развёрнут в Supabase

- Supabase project ref: `aciwbchfucovzmxlmoqw` (EU Central).
- Edge Function: `northstar-advent-api`.
- Endpoint: `https://aciwbchfucovzmxlmoqw.supabase.co/functions/v1/northstar-advent-api`.
- База: семь таблиц с префиксом `northstar_`, изолированных от остальных таблиц проекта.
- Включён RLS; публичные роли не имеют прав на чтение таблиц.
- Проверка ключей выполняется серверной функцией. Ключи сотрудников и главврача хранятся в виде PBKDF2-хешей.
- Коды призов создаются индивидуально и сохраняются в архиве. Один сотрудник может получить не более одного приза за каждый день.
- Даты проверяются сервером в часовом поясе Europe/Berlin.

## API actions

Публичный frontend вызывает Edge Function с заголовком `apikey` (publishable key) и передаёт пользовательскую сессию как `Authorization: Bearer <session-token>`.

- `login` — вход сотрудника или главврача.
- `me`, `logout`, `calendar`, `claim-day` — сессия и календарь.
- `create-staff`, `staff-list`, `disable-staff`, `reset-employee-key` — управление сотрудниками (главврач).
- `update-prize`, `archive`, `rotate-chief-key` — призы, архив и ротация ключа главврача (главврач).

## Backend files

- `supabase/functions/northstar-advent-api/index.ts` — Edge Function.
- `supabase/northstar_schema.sql` — структура таблиц и RLS без действующих credential hashes.
- `supabase/config.toml` — настройки локального развёртывания функции.

## Security

Этот репозиторий публичный. В нём нет действующих ключей, паролей, токенов, хешей ключей или секретного ключа Supabase.

**Не добавляйте** в GitHub секретный API key Supabase, ключ главврача, ключи сотрудников, сессионные токены или реальные персональные/медицинские данные. Publishable key может находиться во frontend только вместе с корректными RLS/серверными проверками; secret/service-role key — только на backend.

Текущая Edge Function требует собственную авторизацию по ключам и сессиям, поэтому для неё отключена стандартная JWT-проверка Supabase gateway (`verify_jwt = false`). Это не отключает проверку доступа внутри кода функции.

См. [SECURITY.md](SECURITY.md).
