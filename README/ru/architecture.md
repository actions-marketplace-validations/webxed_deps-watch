# Архитектура и устройство

Часть [README на русском](../../README.ru.md).

## Архитектура

```mermaid
flowchart TD
    CLI["CLI<br/>deps-watch &lt;project&gt; [флаги]"] --> SCAN
    MCP["MCP-сервер<br/>deps-watch mcp · JSON-RPC по stdio"] --> SCAN

    SCAN["<b>scan.rs</b> — оркестратор<br/>прогресс → stderr · --timeout / --max-time · параллельные воркеры"]

    SCAN --> M["<b>1 · manifest.rs</b><br/>парсинг манифестов 9 экосистем<br/>lock-файлы → транзитивный граф<br/><b>usage.rs</b> (--usage) → ссылки в коде"]
    M --> R["<b>2 · registry.rs</b><br/>последняя версия каждой зависимости"]
    R --> S["<b>3 · security.rs</b> (--security)<br/>адвайзори OSV.dev · --transitive"]
    S --> C["<b>4 · changelog.rs</b> (--changelogs)<br/>CHANGELOG из GitHub-репозитория зависимости"]

    CACHE[("cache.rs<br/>дисковый TTL-кэш")] <-.-> R
    NEX["nexus.rs<br/>--nexus / --cargo-registry<br/>поиск мироров"] -.-> R

    R ==> H
    S ==> H
    C ==> H
    H["<b>http.rs</b><br/>rustls · пул HTTP/1.1 keep-alive<br/>прокси: socks5 / socks4a / http / https<br/>--ca-cert · редиректы · лимит тела 32 MiB"]
    H ==> NET[("crates.io · PyPI · npm · pub.dev · Go proxy<br/>Packagist · NuGet · RubyGems · Maven Central<br/>OSV.dev · GitHub · мироры Nexus")]

    C --> OUT["<b>Отчёт</b><br/>stdout: текст / --json (JSON Schema)<br/>stderr: прогресс<br/>exit: 0 ок · 1 ошибки · 2 аргументы · 3 таймаут"]
```

Та же схема в ASCII (рисуется везде):

```text
 ВХОД         CLI  deps-watch <project> [флаги]
              MCP  deps-watch mcp          (JSON-RPC 2.0 по stdio)
                              │
                              ▼
 ОРКЕСТРАТОР  scan.rs
              прогресс → stderr · --timeout/--max-time · параллельные воркеры
                              │
                              ▼
 1 · МАНИФЕСТЫ  manifest.rs
                парсинг Cargo.toml / package.json / pom.xml / Gemfile / …
                → прямые зависимости;  lock-файлы → транзитивный граф
                usage.rs (--usage) → ссылки на зависимость в исходниках
                              │
                              ▼
 2 · РЕЕСТРЫ    registry.rs ◄── cache.rs (дисковый TTL-кэш)
                последняя версия    nexus.rs (--nexus / --cargo-registry
                каждой зависимости            поиск мироров)
                              │
                              ▼
 3 · SECURITY   security.rs  (--security)
                адвайзори OSV.dev · --transitive → весь граф lock-файлов
                              │
                              ▼
 4 · ЧЕНДЖЛОГИ  changelog.rs (--changelogs)
                фрагмент CHANGELOG из GitHub-репозитория зависимости
                              │
        стадии 2–4 идут через ▼
 СЕТЬ          http.rs
               rustls · пул HTTP/1.1 keep-alive · редиректы · лимит 32 MiB
               прокси: socks5 / socks4a / http / https · --ca-cert
                              │
                              ▼
               crates.io · PyPI · npm · pub.dev · proxy.golang.org
               Packagist · NuGet · RubyGems · Maven Central
               OSV.dev · raw.githubusercontent.com · мироры Nexus
                              │
                              ▼
 ОТЧЁТ         stdout: текст | --json (валидируется JSON Schema)
               stderr: прогресс
               exit:   0 ок · 1 ошибки запросов · 2 аргументы · 3 таймаут
                       · 4 нарушение политики
```

`--update` идёт в обход этого конвейера: он только спрашивает crates.io и GitHub
releases о последней версии и печатает шаги обновления через Cargo и Git.

## Устройство

- **Без git.** Инструмент никогда не запускает git — только локальные файлы и
  публичные API.
- **Только прямые зависимости**, версии резолвятся из lock-файлов, когда они есть.
- **Малый набор крейтов**: `serde`, `serde_json`, `toml`, `serde_yaml`, `semver`,
  `rustls`, `webpki-roots`, `ring` (SHA-256 для upgrade-манифестов). HTTPS —
  `rustls` + ручной HTTP/1.1, без reqwest/hyper/tokio.
- **Параллельные запросы** к реестрам.
- **`#![forbid(unsafe_code)]`**.
