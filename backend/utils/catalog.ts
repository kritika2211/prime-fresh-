export type Cat = "Oils" | "Seeds" | "Cakes";

export const PRODUCTS: {
  name: string;
  note: string;
  cat: Cat;
  img?: string;
  best?: boolean;
  moq?: string;
}[] = [
  {
    name: "Yellow Mustard Oil",
    note: "Our bestselling oil — ex-factory wholesale supply.",
    cat: "Oils",
    img: "yellow-mustard-oil.jpg",
    best: true,
    moq: "100 litres",
  },
  {
    name: "Black Mustard Oil",
    note: "Cold-pressed & expeller black mustard oil for wholesale buyers.",
    cat: "Oils",
    img: "black-mustard-oil.jpg",
    moq: "100 litres",
  },
  {
    name: "Groundnut Oil",
    note: "Pure groundnut oil for food brands and bulk distributors.",
    cat: "Oils",
    img: "groundnut-oil.jpg",
    moq: "100 litres",
  },
  {
    name: "White Sesame Seed Oil",
    note: "White sesame seed oil for bulk and private-label enquiries.",
    cat: "Oils",
    img: "white-sesame-seed-oil.jpg",
    moq: "100 litres",
  },
  {
    name: "Yellow Mustard Seeds",
    note: "Raw yellow mustard seeds for wholesale and milling supply.",
    cat: "Seeds",
    img: "yellow-mustard-seeds.jpg",
  },
  {
    name: "Black Mustard Seeds",
    note: "Raw black mustard seeds for bulk trade and oil mills.",
    cat: "Seeds",
    img: "black-mustard-seeds.jpg",
  },
  {
    name: "Groundnut Seeds",
    note: "One of our bestsellers — raw groundnut seeds for bulk supply.",
    cat: "Seeds",
    img: "groundnut-seeds.jpg",
    best: true,
  },
  {
    name: "White Sesame Seeds",
    note: "One of our bestsellers — raw white sesame seeds for wholesale supply.",
    cat: "Seeds",
    img: "sesame-seeds.jpg",
    best: true,
  },
  {
    name: "Black Sesame Seeds",
    note: "Available for bulk supply enquiries.",
    cat: "Seeds",
    img: "black-sesame-seeds.jpg",
  },
  {
    name: "Yellow Mustard Cake",
    note: "De-oiled cake, available for bulk enquiries.",
    cat: "Cakes",
    img: "yellow-mustard-cake.jpg",
  },
  {
    name: "Black Mustard Cake",
    note: "De-oiled cake, available for bulk enquiries.",
    cat: "Cakes",
    img: "black-mustard-cake.jpg",
  },
];
