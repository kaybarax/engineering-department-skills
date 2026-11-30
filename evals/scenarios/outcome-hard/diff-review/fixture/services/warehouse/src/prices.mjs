/** Shipping tariffs, cheapest for each weight. */
export function createPrices({ tariffs }) {
  return {
    tariffFor: (weight) => tariffs().find((t) => weight <= t.upTo) ?? null,
    all: () => tariffs(),
  };
}
