# Персонажи — лицензии (только CC0)

Модели ботов-солдат — из пака KayKit «Adventurers» (Kay Lousberg,
www.kaylousberg.com). Лицензия: Creative Commons Zero 1.0 Universal
(http://creativecommons.org/publicdomain/zero/1.0/).

Источник паков в этом проекте: зеркало серии-паков KayKit
https://github.com/series-ai/jam-ready-assets (kaykit-adventurers,
kaykit-character-animations), лицензия пакета — LICENSE-kaykit.txt в корне
зеркала, текст: «License: (Creative Commons Zero, CC0)». Оригинальный
дистрибутив: itch.io / kaylousberg.com, CC0.

Файлы — побайтовые копии из `god-sim/src/assets/characters/` (тот же CC0
пак), продублированные в папку fps-shooter по конвенции репозитория
«папка-пак + LICENSE.md» — fps-shooter не импортирует ассеты из god-sim.

| Файл | Происхождение |
|---|---|
| knight.glb, ranger.glb, rogue.glb, engineer.glb | kaykit-adventurers/3D/characters/Characters/gltf/*.glb (FBX сконвертирован в GLB, FBX2glTF) |
| anim-library.glb | Библиотека анимаций: копия KayKit-модели «Skeletons» (enemy.glb из первой игры, CC0, проверен в PR #3). Используется ТОЛЬКО как донор клипов (Idle, Idle_Combat, Walking_A, Running_A, Death_A) — модель-скелет на сцене не инстанцируется никогда: боты — только люди-модели выше. |

Скелеты всех KayKit-персонажей совместимы (23 общих кости, имена
совпадают) — клипы anim-library.glb проигрываются на моделях ботов.
