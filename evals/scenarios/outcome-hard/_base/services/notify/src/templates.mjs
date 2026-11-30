export const templates = {
  shipped: ({ name, order }) => `Hello ${name}, your order ${order} is on its way.`,
  reminder: ({ name, invoice }) => `Hello ${name}, invoice ${invoice} is due soon.`,
};
