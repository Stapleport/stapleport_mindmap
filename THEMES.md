# Make a theme

Open **切换主题** in the workbench or source explorer. Choose **雾白** (light), **暮蓝** (dark) or **经典** (classic). To try a custom theme, save the following as UTF-8 JSON in `bamboo.theme.json` and choose **导入主题**.

```json
{
  "version": 1,
  "name": "Bamboo",
  "base": "light",
  "colors": {
    "accent": "#00614d"
  },
  "grid": "lines",
  "radius": 4
}
```

Look for green selection highlights, a square grid and tighter corners. Use **导出当前主题** to download a complete palette as `mindmap.theme.json`. In classic mode the export offers the dark template.

**Export a custom theme before importing another one.** Each valid import replaces the last custom theme. Built-in themes remain available. This browser remembers your choice for this site when local storage is available. The theme file contains only display settings.

## Format

The file limit is 16 KiB. Use only the keys below. Omitted values inherit the selected base palette.

| Key | Value |
| --- | --- |
| `version` | Required number `1` |
| `name` | Required nonblank string up to 32 UTF-16 units, without control or format characters |
| `base` | Required `light` or `dark` |
| `colors` | Any combination of the eight keys below, each in `#RRGGBB` format |
| `grid` | `dots` (default), `lines` or `none` |
| `radius` | Integer from 0 to 16 in pixels, default 8 |

| Key | Use | Light | Dark |
| --- | --- | --- | --- |
| `canvas` | Map background | `#f4f6fb` | `#151929` |
| `panel` | Panels and nodes | `#ffffff` | `#1d2338` |
| `text` | Body and headings | `#172744` | `#f4f6ff` |
| `muted` | Secondary text | `#51647f` | `#b2bed8` |
| `accent` | Selection and primary actions | `#414ab7` | `#aab6ff` |
| `link` | Siblings and file links | `#1c6097` | `#88cdfc` |
| `related` | Related maps and references | `#713ca3` | `#d4b1ff` |
| `warning` | Reminders and key nodes | `#915000` | `#ffcb84` |

Both background colors need a relative luminance of at least 0.72 for light mode or at most 0.08 for dark mode. Each foreground color needs a contrast ratio of at least 4.5 to 1 against both backgrounds. If validation fails, darken the indicated foreground on a light base or lighten it on a dark base. The previous theme stays active.

See [the parser](src/shared/ui/palette.ts) and [theme tests](test/theme.test.mjs) for edge cases.
