/** "customer;amount" lines. Amounts may use a comma between thousands. */
export function parseAmount(text) {
  return Number(text);
}

export function parseSales(csv) {
  return csv.trim().split('\n').slice(1).map((line) => {
    const [customer, amount] = line.split(';');
    return { customer, amount: parseAmount(amount) };
  });
}
