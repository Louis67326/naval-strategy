/** Names for ships. Everyone draws from the same lists, so no two ships ever carry the same one. */
const MERCHANTS = `Albatross|Bering Star|Cormorant|Dunlin|Evening Tide|Fulmar|Grey Heron|Halcyon|Isbrook|Juniper|Kestrel Bay|Lapwing|Meridian|Nordic Rose|Osprey|Petrel|Quillon|Redshank|Solway|Turnstone|Ursa|Velden|Whimbrel|Yarrow
Amber Coast|Aurelia|Baltic Trader|Barnacle|Bellweather|Blue Marlin|Bright Horizon|Calypso|Cape Linnet|Cardinal|Celandine|Cinnabar|Clementine|Compass Rose|Coral Reach|Curlew|Dawn Chorus|Distant Shore|Dogwood|Eastern Pearl|Eider|Elderflower|Endeavour Bay|Fairwind|Fenwick|Firecrest|Foxglove|Gannet|Golden Hind|Good Measure|Greenfinch|Guillemot|Harvest Moon|Hawthorn|Hazel Grove|Heather Bell|Highland Mist|Honeycomb|Island Spirit|Jasmine|Kingfisher|Kittiwake|Lady Maren|Larkspur|Laurel|Linden|Long Passage|Lucky Penny|Magnolia|Marigold|Marsh Harrier|Merganser|Mistral|Moonraker|Morning Star|Nightjar|North Wind|Northern Lily|Ocean Harvest|Old Faithful|Olive Branch|Orchid|Pacific Dawn|Patience|Pelican|Periwinkle|Pintail|Plover|Polar Trader|Primrose|Providence|Puffin|Quiet Harbour|Razorbill|Red Maple|Rosemary|Rowan|Saffron|Sagebrush|Sanderling|Scarlet Runner|Sea Lavender|Shearwater|Silver Birch|Silver Thread|Skylark|Snow Goose|Solstice|Southern Cross|Sparrowhawk|Spindrift|Starling|Steady Hand|Stonechat|Summer Isle|Sunflower|Swift Current|Tamarind|Teal|Tern|Thistledown|Trade Wind|Tranquil Bay|True North|Tuppence|Valerian|Verbena|Wagtail|Wayfarer|Westering|White Heather|Wild Goose|Willow|Windermere|Winter Garden|Wisteria|Woodpecker|Zephyr`.split(/[|\n]/);
const WARSHIPS = `Adamant|Alert|Ambush|Anvil|Ardent|Arrow|Avenger|Bastion|Battleaxe|Blazer|Boldness|Boxer|Brilliant|Broadsword|Bulwark|Carbine|Centurion|Challenger|Charger|Citadel|Claymore|Conqueror|Courageous|Crossbow|Cutlass|Daring|Dauntless|Decoy|Defender|Defiance|Destiny|Diligence|Dragon|Dreadnought|Duellist|Eagle|Eclipse|Endurance|Exeter|Falchion|Falconer|Fearless|Firedrake|Formidable|Fortitude|Fury|Gallant|Gauntlet|Gladiator|Glorious|Glowworm|Grenadier|Griffin|Guardian|Halberd|Hardy|Harpoon|Havoc|Hector|Hermes|Honour|Hotspur|Hurricane|Illustrious|Imperious|Indomitable|Intrepid|Invincible|Ironclad|Javelin|Jupiter|Justice|Lancer|Leander|Legion|Liberty|Lightning|Lionheart|Loyalty|Magnificent|Majestic|Marksman|Matchless|Musketeer|Nemesis|Northern Watch|Obdurate|Onslaught|Orion|Paladin|Pathfinder|Persistent|Pioneer|Powerful|Prowess|Rampart|Ranger|Rapier|Redoubt|Relentless|Renown|Repulse|Resolution|Retribution|Rifleman|Saber|Safeguard|Scimitar|Sentinel|Sharpshooter|Spartan|Spearhead|Steadfast|Stronghold|Superb|Swiftsure|Talisman|Tenacious|Thunderer|Tireless|Triumph|Trojan|Undaunted|Unity|Valiant|Vanguard|Vengeance|Victorious|Vigilant|Vindicator|Warden|Warrior|Watchful|Whirlwind|Zealous`.split('|');

/** A name that nobody has yet. The same seed and the same names taken always give the same one. */
export function freshName(warship: boolean, taken: ReadonlySet<string>, seed: number): string {
  const list = warship ? WARSHIPS : MERCHANTS;
  const start = Math.abs(Math.floor(seed * 37)) % list.length;
  for (const suffix of ['', ' II', ' III', ' IV', ' V']) {
    for (let i = 0; i < list.length; i++) {
      const name = list[(start + i) % list.length]! + suffix;
      if (!taken.has(name)) return name;
    }
  }
  return `${list[start]} ${Math.floor(seed)}`;
}
