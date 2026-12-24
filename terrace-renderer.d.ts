type Card = { kind: string; id: number };
export function createTerraces(canvas: HTMLCanvasElement): {
  render(pose: number, inputs: Card[], output: string, light: boolean): void;
  setCards(cards: Card[], archive: boolean): void;
  dispose(): void;
};
