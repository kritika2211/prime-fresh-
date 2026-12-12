export type Cat = "Oils" | "Seeds" | "Cakes";
export const PRODUCTS: { name: string; note: string; cat: Cat; img?: string; best?: boolean }[] = [
  { name: "Yellow Mustard Oil", note: "Our bestselling oil.", cat: "Oils", best: true },
  { name: "Sesame Oil", note: "Available for bulk and private-label enquiries.", cat: "Oils" },
  { name: "Yellow Mustard Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "yellow-mustard-seeds.jpg" },
  { name: "Black Mustard Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "black-mustard-seeds.jpg" },
  { name: "Groundnut Seeds", note: "One of our bestsellers.", cat: "Seeds", img: "groundnut-seeds.jpg" },
  { name: "Sesame Seeds", note: "One of our bestsellers.", cat: "Seeds", img: "sesame-seeds.jpg" },
  { name: "Black Sesame Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "black-sesame-seeds.jpg" },
  { name: "Yellow Mustard Cake", note: "De-oiled cake, available for bulk enquiries.", cat: "Cakes", img: "yellow-mustard-cake.jpg" },
  { name: "Black Mustard Cake", note: "De-oiled cake, available for bulk enquiries.", cat: "Cakes", img: "black-mustard-cake.jpg" },
];
