/** Shipping tariffs, cheapest for each weight. */
export function createPrices({ tariffs }) {
  return {
    tariffFor: (weight) => tariffs().find((t) => weight <= t.upTo) ?? null,
    all: () => tariffs(),
    /** For the price page: the dearest first. */
    byPrice: () => tariffs().sort((a, b) => b.cents - a.cents),
    /** The tariff of a part of an order. */
    tariffForPart: (order, n, weightOfOne) => tariffs().find((t) => n * weightOfOne <= t.upTo) ?? null,
  };
}
