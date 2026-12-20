# D&DF Class Automation

A Foundry VTT 13 / dnd5e 5 module that automates the **Dungeons & Devilfruits Expanded** classes with Midi-QOL:

| Class | Subclass |
|---|---|
| Warrior | Ryuo Samurai |
| Martial Artist | Black Leg Style |
| Priest | Infernal Domain |
| Devilforged | Devil Blade |
| Marksman | Sniper |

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

After infusing, choose the weapon's **Fruit Effect** / **Substance Generation** and **Green Blood** features (Green Blood from level 3, a second at 11) from the fruit's own non-Awakening features, or pick **Write my own feature…** when the fruit doesn't have enough. When the fruit is automated by *Devil Fruit Automation*, a feature picked from it gives the weapon the fruit's real automated actions (Hoya Hoya's **Genie Manifestation** really summons the genie); fruit charges they would spend come from your Devil Fruit Infusion Charges. Features you write yourself, and features of fruits that aren't automated, post their text to chat. Change the choices later with the weapon's **Infusion Features: Choose**.

### Fruit Spells

From 3rd level, an infused weapon with the Fruit Conduit property adds its fruit's spells to the Spells tab:
- **Environment Altering, Substance Generator and Special Paramecia**: the fruit's whole spell list.
- **Logia**: the spells you choose under Green Blood Infusion (2–4 cantrips and 1–6 spells, as the table allows). A chooser opens after infusing; change them with the weapon's **Logia Spells: Choose**.
- **Body Enhancer Paramecia and Zoan**: none (no Fruit Conduit).

The spell list is read from the automated fruit's spells and the spells its text links to (Awakenings left out). Nothing above your highest Fruit Spell level shows: 1st at 3rd level, 2nd at 5th, 3rd at 7th, 4th at 9th, 5th from 11th. Spells appear or go away when your Devilforged level changes and when an infusion is removed.

Fruit Spells use Intelligence and no spell slots, cost Devil Fruit Infusion Charges equal to their level (cantrips are free), add the conduit's +1 or +2 to spell attack rolls, and can only be cast while you wield their weapon. Spells of a **Hoya Hoya** weapon are cast by the summoned genie (it concentrates on them); they're refused while the genie isn't out.

## Attack add-ons

**Execute** (Warrior, 5th level) and **Dual Lineage Strike** (Devil Blade) ask which effect to add with one button per effect and a separate **None** button. For Execute, None keeps your weapon's damage type.

## Marksman and Sniper

"Marksman weapon attack" isn't defined in the book, so Lock-On and One Shot One Kill work with any weapon attack. Firearms and slings are recognised by name (Pistol, Rifle, Musket, Bazooka, Shotgun, Machine Gun, Sling…), since D&DF weapons have no firearm property.

- **Lock-On**: a weapon hit marks the creature for 1 minute (no uses, as in the book). Hitting a different creature asks whether to move the mark. The first time on each of your turns you hit the marked creature, the Lock-On dice are added (2d4, 3d4 at 6th, 4d4 at 14th), plus your Wisdom modifier with **Greater Lock-On**. A creature that isn't in the running combat counts every turn as its own. The feature also has **Mark Target** and **End Mark** buttons.
- **Greater Lock-On**: advantage on saving throws against the marked creature's spells and abilities.
- **Special Tactics**: half-caster tactic slots with Wisdom. **Choose Tactics** on the Marksman Spell List picks your known tactics (2 at 2nd level up to 11 at 19th), up to your highest slot level. Unticked tactics are removed.
- **Hawk-Eyed** doubles your Perception proficiency. **Prey Awareness** spends a tactic slot (1 minute per slot level) and whispers how many humanoids are within 600 feet and how many are hostile. **Fleet of Foot** is a bonus-action Dash. **Silencer Shot** is a bonus-action Hide (Stealth roll). **Adaptable Hunter** has one use that comes back when a combat starts.
- **Trick Shot** (10th): after a ranged weapon hit, once per turn, choose Armshot, Bodyshot, Headshot, Legshot or Wingshot (only against flyers), or None. The target makes a Constitution save against your tactic DC. PB uses per long rest, unlimited at 20th.
- **One Shot One Kill** (20th): once on each of your turns, a creature you hit that has 50 or fewer hit points left makes a Constitution save or dies.
- **Ahead of the Curve**: once, an Uncommon or Rare Spirit Surge also lists Observation Haki advancements one rarity higher.
- **Ascended Awareness**: a button opens the Spirit Surge list with Very Rare or lower Observation Haki advancements (other Haki colors once you have them all).
- **Sniper — Scoping**: your firearms and slings get at least 150/600 ft range (their old range comes back if Scoping is removed). **Empowered Bullet**: after a firearm or sling hit, spend a tactic slot for 2d6 + 1d6 per slot level above 1st, or None. **Sniper's Nest**: a toggle effect (no long-range disadvantage); delete it when you leave the nest. **Sniper's Support**: allies attacking your marked creature get advantage, and it sheds dim light (10 ft). **Extreme Range**: +1 damage per 25 feet to the target on a ranged weapon hit.

Left to the table: Expert Reload, the ammo crafters, Extra Attack, the Sniper's Nest one-attack limit and battlefield rules, the Hawk-Eyed alternative skill, and the Armshot item drop.

## Weapon properties

The D&DF Expanded weapon properties (Concealed, Concussing, Defensive, Finisher, Push, Ricochet) can be ticked on any weapon's Details tab. **Defensive** is automated: each Defensive weapon you have equipped gives +1 AC. The others are labels for now.

## Spells

The Priest Spell List feature has a **Choose Holy Powers** button. Spells are found by name, searching in this order:
1. world items, including your own imports
2. the dnd5e and Yaisoula compendiums
3. any other spell compendium

Spells that can't be found are shown greyed out. Domain spells are added as always prepared.

## Notes

- **Stylish Boost**: kicks deal +2, and each later kick hit on the same creature adds another +2, until the end of your next turn.

- Effects that the automation replaces are removed from the feature. The upgrade report lists them.
- Midi-QOL must be set to auto-apply damage and effects for heals, buffs and damage reduction to land on their own.
