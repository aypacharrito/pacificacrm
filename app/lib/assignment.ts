export type AssignmentInputs = {
  buyer: string;
  seller: string;
  costs: string;
  target: string;
};

export const assignmentDefaults: AssignmentInputs = {
  buyer: '',
  seller: '',
  costs: '',
  target: '5000',
};

export function assignmentCents(input: string, allowZero = false): number | null {
  const amount = input.trim().replace(/^\$/, '');
  if (!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,2})?$/.test(amount)) return null;

  // Work in integer cents so equality with a target is exact.
  const [dollars, fraction = ''] = amount.replaceAll(',', '').split('.');
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
  return cents <= 100_000_000_000 && (allowZero || cents > 0) ? cents : null;
}

export function estimateAssignment(inputs: AssignmentInputs) {
  const buyer = assignmentCents(inputs.buyer);
  const seller = assignmentCents(inputs.seller);
  const costs = assignmentCents(inputs.costs, true);
  const target = assignmentCents(inputs.target, true);
  const gross = buyer === null || seller === null ? null : buyer - seller;
  const net = gross === null || costs === null ? null : gross - costs;
  const requiredBuyer = seller === null || costs === null || target === null ? null : seller + costs + target;
  const difference = net === null || target === null ? null : net - target;
  return { buyer, seller, costs, target, gross, net, requiredBuyer, difference };
}
