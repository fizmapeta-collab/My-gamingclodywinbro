# Колыбель — симулятор бога (god-sim/)

Вторая игра репозитория: остров на heightmap-террее 128×128, вода, день/ночь
(~2 минуты), кисти бога (поднять/опустить землю, вода, лес, камни),
орбитальная бог-камера (один палец — вращение, щипок — зум, тап — выбор),
меню/пауза, сохранение в `localStorage` (ключ `godsim:save1`) и HUD
(вера, ресурсы, население, эпоха, время суток).

## Запуск

Зависимости ставятся один раз в **корне репозитория** (`npm ci` из корня) —
`god-sim/` резолвит `three`, `vite`, `typescript` и остальные пакеты через
вышележащий `node_modules`, отдельная установка в папку не нужна.

```bash
npm --prefix god-sim run dev      # дев-сервер
npm --prefix god-sim run build    # tsc --noEmit + vite build → god-sim/dist
npm --prefix god-sim run test     # vitest
npm --prefix god-sim run lint     # eslint
```

## Изоляция от первой игры

У `god-sim/` свои `vite.config.ts`, `tsconfig.json`, `eslint.config.js` и
npm-скрипты. Корневая игра («Осколки Неба») не изменяется: её `npm run
build`/`test`/`lint` в CI идут без правок (job `check`), god-sim проверяется
отдельным job `god-sim`.

## Движок

Модули в `god-sim/src/engine/` скопированы из первой игры (в каждом файле
пометка происхождения): cel-shading (`celShading.ts`), постобработка
(`postprocessing.ts`) с мобильным профилем из PR #9 (`perfProfile.ts`:
DPR ≤ 1.5, без SSAO, bloom 0.5, PCF), машина анимаций (`animation.ts`) и
процедурный аудиодвижок (`audio.ts`).
