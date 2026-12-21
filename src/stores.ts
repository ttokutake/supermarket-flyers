export const stores = [
  {
    id: "yokado",
    tab: "ヨーカドー",
    name: "イトーヨーカドー",
    branch: "浦和店",
  },
  {
    id: "garden",
    tab: "ザ・ガーデン",
    name: "ザ・ガーデン自由が丘",
    branch: "浦和店",
  },
  {
    id: "fuji",
    tab: "富士ガーデン",
    name: "富士ガーデン",
    branch: "浦和コルソ店",
  },
  {
    id: "yaoko",
    tab: "ヤオコー",
    name: "ヤオコー",
    branch: "浦和パルコ店",
  },
  {
    id: "inageya",
    tab: "いなげや",
    name: "いなげや",
    branch: "浦和ときわ店",
  },
] as const;

export function selectedIndex(hash: string) {
  const index = stores.findIndex((store) => hash === `#${store.id}`);
  return index < 0 ? stores.findIndex((store) => store.id === "yaoko") : index;
}

export function move(index: number, key: string) {
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return stores.length - 1;
    case "ArrowRight":
      return (index + 1) % stores.length;
    case "ArrowLeft":
      return (index + stores.length - 1) % stores.length;
    default:
      return undefined;
  }
}
