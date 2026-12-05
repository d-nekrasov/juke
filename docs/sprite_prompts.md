# JUKE! — промпты для спрайтов (Vertical Slice)

Промпты на английском: генераторы изображений лучше понимают его. Каждый промпт = блок **STYLE** + блок ассета.

## Как генерировать

1. **Сначала RB (лист 1).** Лучший результат сохрани как референс. Каждый следующий лист генерируй с этим изображением во вложении и фразой из блока STYLE про референс: так стиль и пропорции будут одинаковыми.
2. **Фон.** Прозрачный, если генератор умеет. Если нет — сплошной `#FF00FF` (маджента), я вырежу его скриптом.
3. **Сетка.** Кадры одного размера в ровной сетке с пустыми промежутками. Не важно, если пиксели получатся не идеальными: я уменьшу каждый кадр до целевого размера (nearest-neighbor) и почищу палитру.
4. **Что не нужно генерировать:** газон, линии разметки, цифры ярдов, HUD — их рисует код, чтобы они идеально совпадали с сеткой игры.
5. Клади результаты в `assets/raw/` с именами из заголовков (`rb.png`, `dl.png` …).

**Камера:** вид сверху с небольшим наклоном (top-down 3/4). Игра вертикальная: RB бежит **вверх** по экрану, мы видим его **со спины**. Защитники стоят лицом **вниз**, к игроку. Преследователь бежит за RB, тоже вверх, со спины.

**Команды (вымышленные):** атака (RB, союзник) — *Harbor Hounds*, синий с белым, номера 22 и 64. Защита (DL, LB, преследователь) — *Ironclad Rams*, тёмно-красный с золотом, номера 9, 52, 55.

---

## STYLE (вставлять в начало каждого промпта)

```
Modern hi-bit pixel art in the spirit of 16-bit sports arcade games, original design, crisp hard pixel edges, no anti-aliasing, no blur, limited palette (max ~24 colors per sheet), 1-pixel dark outline, simple 2-3 tone cel shading with a soft top-left light source. Top-down 3/4 camera with a slight tilt, so helmets, shoulder pads and jersey numbers are readable. Sprite sheet: identical frame cells in a strict grid, empty gutter between cells, character centered in each cell, feet on the same baseline in every frame. Transparent background (or flat solid #FF00FF if transparency is unavailable). No text, no labels, no frame numbers, no ground, no drop shadow outside the character, no logos of real teams or leagues.
If a reference image is attached: match its exact art style, proportions, outline thickness and palette.
```

---

## 1. `rb.png` — Running Back (герой)

```
[STYLE]
Sprite sheet of an American football running back, team "Harbor Hounds": royal blue jersey with white number 22, white pants, blue helmet with a grey face mask, white gloves, black cleats. Athletic, slightly stocky heroic proportions, big shoulder pads. Carries a brown football tucked in his right arm. Viewed from BEHIND, running toward the top of the image.
Each cell is 48x64 pixel-art pixels, drawn at 8x scale (each art pixel = 8x8 screen pixels). 4 columns x 4 rows:
Row 1: run cycle, 4 frames (legs and arms alternate, ball stays tucked).
Row 2: idle stance; receiving handoff (arms open); hard cut to the left (body leaning left, planting right foot); hard cut to the right (mirror).
Row 3: juke move, 3 frames (fake one way, sharp shoulder dip, explode the other way); spin-free sprint frame with longer stride.
Row 4: being tackled, 2 frames (knocked forward, falling face down, ball still held); touchdown celebration, 2 frames (ball raised high with one arm).
```

## 2. `dl.png` — Defensive Lineman

```
[STYLE]
Sprite sheet of a big American football defensive lineman, team "Ironclad Rams": dark crimson jersey with gold number 9, gold pants, crimson helmet with a black face mask, black gloves. Very wide, heavy, low silhouette — clearly bigger and broader than a running back. Viewed from the FRONT, facing the bottom of the image.
Each cell is 56x56 pixel-art pixels, drawn at 8x scale. 4 columns x 2 rows:
Row 1: three-point stance, 2 frames (subtle breathing); ready stance upright; lunge/tackle forward with arms out.
Row 2: missed tackle (stumbling, off balance); being blocked (pushed back, upper body leaning back, arms locked with an unseen blocker); knocked down; empty cell.
```

## 3. `lb.png` — Linebacker

```
[STYLE]
Sprite sheet of an American football linebacker, team "Ironclad Rams": dark crimson jersey with gold number 52, gold pants, crimson helmet with a black face mask. Compact, athletic, noticeably smaller and quicker-looking than the defensive lineman. Viewed from the FRONT, facing the bottom of the image.
Each cell is 48x56 pixel-art pixels, drawn at 8x scale. 4 columns x 2 rows:
Row 1: waiting crouch, 2 frames; reading (head turned, eyes on the ball carrier, weight centered); committed lean to HIS left = image right (weight clearly shifted, one foot planted).
Row 2: committed lean to image left (mirror); lunge tackle toward image right; lunge tackle toward image left; missed tackle (sprawling, losing balance).
The weight shift in the committed frames must read clearly from the silhouette alone, without color.
```

## 4. `ally.png` — Offensive Blocker (союзник)

```
[STYLE]
Sprite sheet of an American football offensive lineman, team "Harbor Hounds": white jersey with royal blue number 64, blue pants, blue helmet with a grey face mask. Big and wide. Viewed from BEHIND, facing the top of the image (same team and direction as the running back).
Each cell is 56x56 pixel-art pixels, drawn at 8x scale. 4 columns x 1 row:
ready stance; driving forward into a block (arms extended, low pad level), 2 frames; pancake block finish (pushing forward, triumphant).
```

## 5. `pursuer.png` — преследователь

```
[STYLE]
Sprite sheet of an American football safety chasing a ball carrier, team "Ironclad Rams": dark crimson jersey with gold number 55, gold pants, crimson helmet. Lean and fast. Viewed from BEHIND, running toward the top of the image.
Each cell is 48x64 pixel-art pixels, drawn at 8x scale. 4 columns x 2 rows:
Row 1: sprint cycle, 4 frames, leaning forward aggressively.
Row 2: diving tackle, 3 frames (launch, full extension with arms reaching forward, landing); empty cell.
```

## 6. `stands.png` — трибуны (боковые полосы)

```
[STYLE]
Vertical, seamlessly tileable strip of a daytime football stadium sideline seen from above at a slight tilt: a narrow strip of track/turf edge next to the field, then a low padded wall, then rows of stands with a cheering crowd of tiny pixel spectators in blue and white with a few crimson fans. Bright sunny day.
Image size 32x256 pixel-art pixels, drawn at 8x scale. The top and bottom edges must tile seamlessly when stacked vertically. Provide two versions side by side: left sideline (wall on the right side of the strip) and right sideline (mirror), with a gutter between them.
```

## 7. `crowd.png` — трибуны, анимация реакции

```
[STYLE]
Same stadium stands as the reference, 4 frames side by side, each 32x64 pixel-art pixels at 8x scale: calm crowd; crowd clapping; crowd jumping with arms raised; crowd waving blue flags and scarves. Seamless top and bottom edges.
```

## 8. `endzone.png` — End Zone

```
[STYLE]
Top-down tileable end zone turf texture for an American football field: deep royal blue turf with subtle mowing stripes. Large bold white pixel-art letters reading "HOUNDS" centered across it.
Image size 300x72 pixel-art pixels, drawn at 4x scale. Clean, flat, readable.
```

## 9. `fx.png` — эффекты

```
[STYLE]
Sprite sheet of small game effects, each cell 32x32 pixel-art pixels at 8x scale, 6 columns x 3 rows:
Row 1: grass and dirt particles kicked up by a cleat, 4 frames (burst then scatter); cleat mark on grass; small dust puff.
Row 2: impact spark/hit flash, 3 frames (white-yellow star burst); speed lines streak; sweat drops; empty.
Row 3: danger marker — two bold downward chevrons, white with dark outline; safe-lane marker — two bold upward chevrons, bright green with dark outline; question mark bubble; exclamation bubble; football icon; small star.
```

## 10. `logo.png` — логотип и надписи

```
[STYLE but text IS allowed here]
Bold arcade pixel-art game logo reading "JUKE!" with chunky letters, yellow-gold fill, thick dark outline, slight forward slant suggesting speed, motion streaks behind it, a small football as the dot of the exclamation mark. Transparent background. Image 160x64 pixel-art pixels at 6x scale.
Also, as separate items on the same sheet with gutters: the words "TOUCHDOWN!", "JUKE!", "TACKLED", "CAUGHT", "NEW BEST!" in the same chunky arcade style, each about 120x24 pixel-art pixels.
```

---

## Если что-то не получается

- **Персонаж «плывёт» между кадрами.** Генерируй по одной строке, каждый раз прикладывая референс: «Same character as attached, only row 3 frames».
- **Не тот ракурс.** Добавь в промпт: «camera is behind and above the player, we see his back and the back of the helmet».
- **Слишком гладко, «не пиксель».** Добавь: «true low-resolution pixel art upscaled with nearest neighbor, visible square pixels».
- **Лишний текст или номера кадров.** Повтори: «absolutely no text».

---

# Доп. листы (v2): то, что сейчас рисует код

Основа — механики, которых не было в Vertical Slice: Trucking, Clutch, обманка LB, Daily-призрак, а также надписи, которые сейчас набираются шрифтом 5×7. Каждый лист — **новый файл**, старые раскладки (`FRAMES`, `WORDS`) не трогаем. Генерировать так же: блок **STYLE** + ассет, `rb.png` во вложении как референс.

**Из первого набора в коде пока не используются** `fx` grass, cleat и speed: траву и следы рисуют частицы, а линии скорости вертикальные, тогда как спрайт горизонтальный.

Порядок по пользе: 11 → 12 → 13 → 14 → 15 → 16.

## 11. `words2.png` — надписи событий

Сейчас `FAKE +40`, `CLUTCH!`, `TRUCK!`, `BLOCK +10`, `GO!`, `PAUSED`, `← CUT! →` — это мелкий системный шрифт поверх поля. Цифры очков оставляем коду, рисуем только слова.

```
[STYLE but text IS allowed here]
Same chunky arcade pixel-art lettering as the attached "JUKE!" logo sheet: thick dark outline, slight forward slant, bold blocky letters. Transparent background. Separate items stacked vertically with clear gutters, each word about 120x24 pixel-art pixels, drawn at 6x scale:
"FAKE!" in gold-yellow; "CLUTCH!" in icy light blue with a small motion streak; "TRUCK!" in hot orange with cracked/impact edges; "BLOCK!" in light blue; "GO!" large, white with gold outline accent (about 80x32); "PAUSED" in gold; "CUT!" in icy light blue with a small arrow on each side pointing left and right; "DAILY" in gold; "NEW DAILY BEST!" in gold.
```

## 12. `rb2.png` — RB: новые движения

Trucking сейчас показан только надписью и тряской, Clutch — обычным cut.

```
[STYLE]
Same running back as the attached reference (Harbor Hounds, blue jersey number 22, ball tucked in right arm), viewed from BEHIND, running toward the top of the image.
Each cell is 48x64 pixel-art pixels, drawn at 8x scale. 4 columns x 2 rows:
Row 1: trucking, 3 frames (lowering the shoulder, crashing forward through contact with a burst of power, breaking free still upright); heavy power-run stride with forward lean and orange-tinged intensity (no aura, just body language).
Row 2: clutch dodge, 3 frames (sudden sidestep to image left with the body almost horizontal, foot planting hard, recovering into a sprint); "on fire" sprint frame with the ball held high and tight, chin down.
Feet on the same baseline as the reference frames. The clutch frames are mirrored in code for the right side.
```

## 13. `dl2.png` + `lb2.png` — реакция защиты

DL после Trucking стоит в стойке; LB при обманке только трясётся.

```
[STYLE]
Same defensive lineman as the attached reference (Ironclad Rams, crimson jersey number 9), viewed from the FRONT, facing the bottom of the image.
Each cell is 56x56 pixel-art pixels, drawn at 8x scale. 4 columns x 1 row:
getting trucked, 3 frames (hit in the chest and knocked backward, legs off the ground, flat on his back with stars around the helmet); sitting up dazed, shaking head.
```

```
[STYLE]
Same linebacker as the attached reference (Ironclad Rams, crimson jersey number 52), viewed from the FRONT, facing the bottom of the image.
Each cell is 48x56 pixel-art pixels, drawn at 8x scale. 4 columns x 1 row:
nervous fidget while committed (weight still shifted to image right, knees bouncing, head twitching toward the other side); biting on the fake — whipping his body from image right to image left, 2 frames; juked and fooled (both feet crossed, twisting the wrong way, nearly falling).
The fidget frame must still read as "committed to image right" from the silhouette alone.
```

## 14. `ghost.png` — призрак лучшего забега дня

Сейчас это RB с прозрачностью 40% — путается с героем.

```
[STYLE]
A ghostly silhouette version of the attached running back: same pose set and proportions, but rendered as a flat translucent-looking pale cyan-white figure with a lighter inner glow and a 1-pixel bright cyan outline, no jersey details, no number, small trailing wisps at the feet. Viewed from BEHIND, running toward the top of the image.
Each cell is 48x64 pixel-art pixels, drawn at 8x scale. 4 columns x 2 rows:
Row 1: run cycle, 4 frames (match the reference run cycle timing and poses).
Row 2: fading out after being tackled, 3 frames (dissolving into pixels from bottom to top); small arrow marker pointing up with the head silhouette (16x16, centered in the cell).
Background must be fully transparent; the ghost colors must stay readable on green grass.
```

## 15. `fx2.png` — эффекты новых механик

```
[STYLE]
Sprite sheet of small game effects, each cell 32x32 pixel-art pixels at 8x scale, 6 columns x 3 rows:
Row 1: trucking impact, 4 frames (orange-white shockwave ring expanding, then breaking into chunks); torn turf chunk; flying helmet-crash stars.
Row 2: clutch near-miss, 3 frames (icy blue whoosh arc sweeping past, then thin afterimage lines); pursuer grass slide streak (long skid mark, can span the cell width); dust cloud puff, 2 frames.
Row 3: touchdown confetti, 4 frames (blue, white and gold paper bits bursting and falling); camera flash sparkle from the stands; firework burst in gold.
```

## 16. `hud.png` — иконки HUD и меню

Сейчас HUD — только текст и прямоугольники.

```
[STYLE]
Sheet of tiny UI icons, each cell 16x16 pixel-art pixels at 8x scale, 8 columns x 2 rows, bold readable silhouettes with a 1-pixel dark outline, works on a dark navy panel:
Row 1: pursuer helmet icon (crimson helmet, side view); football (touchdown counter); flame (streak multiplier); orange shoulder-pad crash icon (trucking ready); calendar page with a small star (daily); trophy (best); speaker on; speaker muted.
Row 2: vibration/shake icon; pause bars; play triangle; retry circular arrow; small ghost head (pale cyan); stopwatch; up chevron gold; down chevron gold.
```
