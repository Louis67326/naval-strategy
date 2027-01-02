/** Hull colours an owner can choose. A ship stores the position in this list, so new ones go at the end. */
export const PAINTS: readonly { name: string; colour: number }[] = [
  { name: 'Navy blue', colour: 0x1f3f66 }, { name: 'Sky blue', colour: 0x4f8fb8 }, { name: 'Sea green', colour: 0x2a7a6c }, { name: 'Forest green', colour: 0x2f5d46 },
  { name: 'Red', colour: 0xa8322a }, { name: 'Orange', colour: 0xd8702a }, { name: 'Yellow', colour: 0xe0b030 }, { name: 'White', colour: 0xe7ebe8 },
  { name: 'Grey', colour: 0x7d8890 }, { name: 'Black', colour: 0x23282d }, { name: 'Violet', colour: 0x5d4580 }, { name: 'Pink', colour: 0xc8648a },
];
/** Patterns over the hull colour. A ship stores the position in this list, so new ones go at the end; material.ts draws them. */
export const LIVERIES: readonly string[] = ['Plain', 'White band', 'Bow stripes', 'Dark below', 'Yellow line', 'Slanted bars'];
