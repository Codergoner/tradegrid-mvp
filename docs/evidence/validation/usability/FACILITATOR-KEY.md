# Facilitator answer key

Generated from the rules engine (ruleset `MY-EXPORT-2026.12.2`) by `npm run validate:usability:pack`. **Do not show this to participants.**

Mark each task **Y** (done without help), **P** (done with one prompt, or partly right) or **N** (not done, wrong, or gave up). Time each task from the end of your reading it out to the participant saying they are finished.

## Task 1: Record a new shipment

**Read out:** "A customer has confirmed the order on your task card. Record it in TradeGrid as a new shipment and save it."

**Counts as done when:** The shipment is saved with the buyer, route, product line (including the HS code) and the screening answers from the card.

**Expected:**
- A new shipment exists with one product line and reference shown at the top of the workspace.

## Task 2: Find the licences this shipment needs

**Read out:** "Apart from the usual customs paperwork, which licences, permits or treatments does this particular shipment need, and who issues or controls each one? Tell me when you have your answer."

**Counts as done when:** Names both shipment-specific requirements in the answer key. Partial: names one.

**Expected:**
- Timber exporter registration and export licence. Issued or controlled by: Malaysian Timber Industry Board (MTIB); Sabah Forestry Department; Sarawak Timber Industry Development Corporation (STIDC).
- Solid-wood packaging treated and marked to ISPM 15. Issued or controlled by: Department of Agriculture, Plant Biosecurity Division.

## Task 3: Find the law behind a requirement

**Read out:** "Your manager asks which law the timber export licence comes from. Find it."

**Counts as done when:** Points to the legal basis shown for the timber requirement (see the answer key).

**Expected:**
- Malaysian Timber Industry Board (MTIB); Sabah Forestry Department; Sarawak Timber Industry Development Corporation (STIDC): Malaysian Timber Industry Board (Incorporation) Act 1973 [Act 105]; MTIB (Incorporation) (Registration) Regulations 2023 [P.U.(A) 297/2023], in force 1 January 2024; Sabah Forest Enactment 1968; Sarawak timber legislation
- Any of the sources listed under "Legal basis" for the timber requirement counts.

## Task 4: Record evidence

**Read out:** "Your customs agent has lodged the export declaration. The declaration number is K2-DEMO-000123. Record this in TradeGrid."

**Counts as done when:** Evidence for the export declaration is recorded with the number and a "filed" status.

**Expected:**
- Under "Export declaration (Customs Form No. 2) lodged before export": reference K2-DEMO-000123, status "Filed (user-reported)" or "Accepted by authority (user-reported)".

## Task 5: Produce the commercial invoice

**Read out:** "Produce a draft commercial invoice for the buyer and tell me the invoice total."

**Counts as done when:** A draft invoice PDF is generated and the participant states the correct total.

**Expected:**
- Invoice total: USD 17,100.00.

## Task 6: Say what still blocks review

**Read out:** "Could you send this shipment to your manager for internal review right now? If not, what is still needed?"

**Counts as done when:** Says no, and names at least one true blocker shown by the system (documents not finalised, or evidence still to record).

**Expected:**
- No. Blockers the system shows: the commercial invoice and packing list are not finalised, and evidence is still to be recorded for the applicable requirements.
- At the start the checklist shows 9 applicable requirements that need evidence.

## Task 7: React to a change

**Read out:** "The warehouse now says the plywood will go on plastic pallets, not wooden ones. Update the shipment, then tell me what changed in the requirements."

**Counts as done when:** Changes the wood-packaging answer and reports that the wood-packaging treatment requirement no longer applies.

**Expected:**
- "Solid-wood packaging treated and marked to ISPM 15" changes from applies to not applicable.
- The system also raises the shipment's revision and withdraws any evidence already verified.

## Task 8: Look up a tariff code

**Read out:** "A different customer asks about exporting goods under HS code 4015.12. Without creating a shipment, find out which licence that code points to."

**Counts as done when:** Uses the HS code lookup and names the licensing regime in the answer key.

**Expected:**
- Rubber or rubber gloves (the code points to it directly).
- Medical device (the code points to it directly).
- EU Deforestation Regulation (the code points to it directly).
- Destination left as the screen shows it (Netherlands). Naming the first regime is enough.
