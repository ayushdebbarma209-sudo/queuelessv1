# MediClaim — health insurance claim portal

A working demo of a health insurance claim system. A person files a claim, proves
identity with a policy match and a one-time code, adds the hospital bill, and
follows the claim from submission to settlement. The insurer side has a desk to
move claims forward. PM-JAY is built in.

## Run it

Follow the [root setup](../README.md) and open http://localhost:8000/health-claims/.
Run `npm test` here to check the claim rules. The original design documents describe the standalone version.

## What works

| Page | What it does |
| --- | --- |
| Home | The flow, the verification rules and the PM-JAY summary. |
| File a claim | Five steps: identity, code, policy match, bill, review. |
| Track a claim | Claim number and last four mobile digits show the stage and history. |
| PM-JAY scheme | Cover, eligibility, steps, packages and a searchable hospital list. |
| Insurers | All 31 insurers with FY 2024-25 premium, claims and claim ratio. |
| Insurer desk | Every claim with a button to move it forward or reject it. |

Sample claims are seeded on the first load, so tracking and the desk look full
without any data entry.

## Documentation

`DOCS.md` (and `MediClaim-documentation.pdf`) explains how the site was built,
how the claim logic works, every data table with its source, and the references.
Rebuild the PDF with:

```sh
npx marked -i DOCS.md -o docs-body.html
node scripts/docs-print.mjs docs-body.html docs.html
# print docs.html to PDF from a browser
```

## Data

- `src/data/reference.ts` holds every insurer, sample policy, hospital and
  PM-JAY package. Replace the rows there.
- Insurer figures: IRDAI Handbook 2024-25, Table 62 (health insurance), FY
  2024-25, in ₹ lakh. The Insurers page shows ₹ crore.
- PM-JAY facts: the NHA scheme summary supplied for this project.
- Policy and hospital rows are invented. Do not use real personal data.

## Rules in the code

`src/lib/claims.ts` holds the logic that matters:

- `verifyIdentity` needs the policy number, holder name, date of birth and the
  last four mobile digits to match one record.
- `createOtp` and `checkOtp` give a six-digit code with a five-minute life and
  three tries.
- `nextStatus` moves a claim one stage at a time: submitted, verifying, insurer
  review, approved, settled. `rejected` ends the flow.

## Demo limits

- The one-time code is shown on screen. The code stays in the browser.
- Claims live in `localStorage`. `POST /api/claims` only returns a dispatch
  receipt (see `../server.js`).
- No insurer, hospital or government system is contacted.
