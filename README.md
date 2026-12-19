# D&DF Class Automation

A Foundry VTT 13 / dnd5e 5 module that automates the **Dungeons & Devilfruits Expanded** classes with Midi-QOL:

| Class | Subclass |
|---|---|
| Warrior | Ryuo Samurai |
| Martial Artist | Black Leg Style |
| Priest | Infernal Domain |
| Devilforged | Devil Blade |

All feature text is the book's own wording, taken from the installed *Dungeons & Devilfruits Expanded* module.

## Requirements

- Dungeons & Devilfruits Expanded (provides the class items and book text)
- Midi-QOL, DAE, socketlib and libWrapper
- Times Up (recommended, so effect durations expire)

## GM tools

At the top of the **Actors** sidebar, the GM sees three buttons:

- **Upgrade D&DF Classes**: updates each chosen sheet in place. Matched by name, the class, subclass and class features get the book text and automation. Missing features are added. Each feature is linked to the class or subclass that grants it, so it appears in the correct section. Nothing else on the sheet changes. A report is whispered to the GM.
- **Spirit Surge**: the GM picks characters and a rarity. Each player then gets a list containing only the Spiritual Advancements they qualify for:
  - the awarded rarity or lower (Common means Amateur Haki), each shown with its full book description
  - prerequisites met (linked advancements, Qualities of a King, character level, Devil Fruit type, spellcaster)
  - Haki tier rules: Tier 2 needs 4 advancements of that color and Tier 3 needs 6; Amateur doesn't count
  - not already taken, unless the advancement is repeatable

  The pick is added to their sheet and posted to chat with its description. If no player is online for that character, the GM picks.
- **Universal Features**: turn Universal Features and Special Reactions on or off for every player character. The same menu is in *Module Settings*.

The module also builds a world compendium, **D&DF Classes — Automated**, from the D&DF Expanded classes. Use it for new characters and for level-ups.

## Devilforged: Devil Fruits

Drag a Devil Fruit (from a compendium such as *Devil Fruits — Automated*, the Items sidebar, or a sheet) onto:
- a fruit slot in the **Infuse Devil Fruit** dialog: its name, type and rarity are filled in from the fruit's text;
- a Devilforged character's sheet: choose **Infuse into a weapon** (opens the dialog with the fruit filled in) or **Add to the sheet**.

A fruit infused from the character's own sheet is consumed (removed). Compendium fruits are left as they are.

After infusing, choose the weapon's **Fruit Effect** / **Substance Generation** and **Green Blood** features (Green Blood from level 3, a second at 11) from the fruit's own non-Awakening features, or pick **Write my own feature…** when the fruit doesn't have enough. Each becomes an action on the weapon; change them later with the weapon's **Infusion Features: Choose**.

## Weapon properties

The D&DF Expanded weapon properties (Concealed, Concussing, Defensive, Finisher, Push, Ricochet) can be ticked on any weapon's Details tab. **Defensive** is automated: each Defensive weapon you have equipped gives +1 AC. The others are labels for now.

## Spells

The Priest Spell List feature has a **Choose Holy Powers** button. Spells are found by name, searching in this order:
1. world items, including your own imports
2. the dnd5e and Yaisoula compendiums
3. any other spell compendium

Spells that can't be found are shown greyed out. Domain spells are added as always prepared.

## Notes

- Effects that the automation replaces are removed from the feature. The upgrade report lists them.
- Midi-QOL must be set to auto-apply damage and effects for heals, buffs and damage reduction to land on their own.
