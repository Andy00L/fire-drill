const DUTIES_AND_PAYMENT = `CONDITIONS
Duties After Loss
In case of a loss you must:
a. give prompt notice to us;
b. prepare an inventory of the damaged personal property. Attach all bills, receipts and other papers that justify the figures;
Loss Settlement
Covered property losses are settled at actual cash value at the time of loss.
Deductible
We will pay only that part of the loss that exceeds the deductible shown in the Declarations.`;

const EXCLUSIONS = `EXCLUSIONS
We do not insure for loss caused directly or indirectly by any of the following:
1. Earth movement.
2. Water damage, meaning:
a. flood, surface water, waves or overflow of a body of water;
b. water which backs up through sewers.`;

/** Our own words, in the order and the layout that US renters policies use. */
export const LISTED_CAUSES_POLICY = [
  `RENTERS POLICY
COVERAGE C - PERSONAL PROPERTY
We cover personal property owned or used by an insured while it is anywhere in the world.
Special Limits
The special limit for each category below is the total limit for each loss for all property in that category.
a. $200 on money, bank notes and coins.
b. $1,500 for loss by theft of jewelry, watches and furs.
c. $2,500 on property, on the residence premises, used for business purposes.
d. $500 on property, away from the residence premises, used for business purposes.`,
  `CAUSES WE COVER
We insure for direct physical loss to the property described in Coverage C caused by any of the following perils:
1. Fire or lightning.
2. Windstorm or hail.
This peril does not include loss caused by rain unless the wind first opens the roof.
3.Theft, including attempted theft and loss of property from a known place when it is likely that the prop-
erty has been stolen.`,
  `4. Accidental discharge or overflow of water or steam from within a plumbing or heating system.
${EXCLUSIONS}`,
  DUTIES_AND_PAYMENT,
];

export const EVERY_CAUSE_POLICY = [
  `HOME POLICY
COVERAGE C - PERSONAL PROPERTY
We cover personal property owned or used by an insured while it is anywhere in the world.
The following groups of personal property are covered only up to the special limit shown on your Declarations.
a. Money, bank notes and coins.
b. Theft of jewelry, watches and furs.
We insure against risk of direct physical loss to property described in Coverages A, B and C.
We do not insure, however, for loss:
a. caused by mysterious disappearance;
b. caused by wear and tear.`,
  EXCLUSIONS,
  DUTIES_AND_PAYMENT,
];

export const CAR_POLICY = [
  `PERSONAL AUTO POLICY
COLLISION COVERAGE
We will pay for direct and accidental loss to your covered auto, less the deductible shown in the Declarations.
We will pay for loss caused by:
1. Fire;
2. Theft or larceny;
3. Hail, water or flood.
We do not provide coverage for loss to money or to electronic equipment.
We will pay the lesser of the actual cash value of the stolen or damaged property, or the amount necessary to repair it.`,
];
