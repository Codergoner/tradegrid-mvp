// Malaysia's trade agreements and the proof of origin each one uses.
// Position reviewed on 2026-12-23. Form names follow the Royal Malaysian Customs rules-of-origin FAQ; entry-into-force dates
// follow MITI's FTA portal. Partner lists are the treaty parties and were not individually re-verified for this ruleset.
// Deterministic reference data: it says which agreement COULD support a claim, never that the goods qualify.

const ASEAN = ['Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Myanmar', 'Philippines', 'Singapore', 'Thailand', 'Vietnam']
const ISSUER = 'Issued by MITI through ePCO (Dagang Net) after an approved Cost Analysis'
const FTA_PORTAL = 'https://fta.miti.gov.my/index.php/pages/view/4'

export const AGREEMENTS_REVIEWED = '2026-12-23'

export const AGREEMENTS = [
  { code: 'ATIGA', short: 'ATIGA', name: 'ASEAN Trade in Goods Agreement', partners: ASEAN, proof: 'Form D (e-Form D)', issuer: ISSUER, status: 'in_force', inForce: '2010-05-17',
    selfCertification: 'Yes. ASEAN-Wide Self-Certification: a MITI-registered Certified Exporter declares origin on the invoice (since 20 September 2020).',
    note: 'e-Form D is exchanged through the ASEAN Single Window; a paper Form D is only a fallback during a system outage. The Second Protocol to Amend ATIGA is signed but not yet in force.', url: 'https://www.miti.gov.my/index.php/pages/view/pco' },
  { code: 'ACFTA', short: 'ACFTA', name: 'ASEAN–China Free Trade Area', partners: [...ASEAN, 'China'], proof: 'Form E', issuer: ISSUER, status: 'in_force', inForce: null,
    selfCertification: 'None found for this ruleset.', note: 'The ACFTA 3.0 Upgrade Protocol was reported in force from 1 December 2026 (secondary sources); confirm any changed origin procedure with MITI.', url: FTA_PORTAL },
  { code: 'AKFTA', short: 'AKFTA', name: 'ASEAN–Korea Free Trade Area', partners: [...ASEAN, 'Korea (South)'], proof: 'Form AK', issuer: ISSUER, status: 'in_force', inForce: null, selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'AJCEP', short: 'AJCEP', name: 'ASEAN–Japan Comprehensive Economic Partnership', partners: [...ASEAN, 'Japan'], proof: 'Form AJ', issuer: ISSUER, status: 'in_force', inForce: '2009-02-01', selfCertification: 'Not verified for this ruleset.', url: FTA_PORTAL },
  { code: 'AANZFTA', short: 'AANZFTA', name: 'ASEAN–Australia–New Zealand Free Trade Area', partners: [...ASEAN, 'Australia', 'New Zealand'], proof: 'Form AANZ', issuer: ISSUER, status: 'in_force', inForce: '2010-01-01',
    selfCertification: 'Not verified for this ruleset.', note: 'The Second Protocol entered into force for Malaysia in April 2025.', url: FTA_PORTAL },
  { code: 'AIFTA', short: 'AIFTA', name: 'ASEAN–India Free Trade Area (Trade in Goods Agreement)', partners: [...ASEAN, 'India'], proof: 'Form AI', issuer: ISSUER, status: 'in_force', inForce: '2010-01-01',
    selfCertification: 'No.', note: 'Indian importers must hold origin information under CAROTAR 2020, so expect requests for the origin criteria and cost data behind the form.', url: FTA_PORTAL },
  { code: 'AHKFTA', short: 'AHKFTA', name: 'ASEAN–Hong Kong, China Free Trade Agreement', partners: [...ASEAN, 'Hong Kong'], proof: 'Form AHK', issuer: ISSUER, status: 'in_force', inForce: '2019-10-13', selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'RCEP', short: 'RCEP', name: 'Regional Comprehensive Economic Partnership', partners: [...ASEAN, 'China', 'Japan', 'Korea (South)', 'Australia', 'New Zealand'], proof: 'Form RCEP', issuer: ISSUER, status: 'in_force', inForce: '2022-03-18',
    selfCertification: 'Yes. Declaration of Origin by an Approved Exporter.', url: 'https://www.customs.gov.my/en/business/facilitation/rules-of-origin-roo/faq-rules-of-origin' },
  { code: 'CPTPP', short: 'CPTPP', name: 'Comprehensive and Progressive Agreement for Trans-Pacific Partnership', partners: ['Australia', 'Brunei', 'Canada', 'Chile', 'Japan', 'Mexico', 'New Zealand', 'Peru', 'Singapore', 'Vietnam', 'United Kingdom'], proof: 'Certification of origin (minimum data requirements) or Form CPTPP', issuer: 'Completed by the exporter, producer or importer; MITI also issues Form CPTPP through ePCO', status: 'in_force', inForce: '2022-11-29',
    selfCertification: 'Yes. The exporter, producer or importer may complete the certification of origin.', note: 'In force between Malaysia and the United Kingdom since 15 December 2024.', url: 'https://fta.miti.gov.my/index.php/pages/view/tpp_cptpp' },
  { code: 'MJEPA', short: 'MJEPA', name: 'Malaysia–Japan Economic Partnership Agreement', partners: ['Japan'], proof: 'Form MJEPA', issuer: ISSUER, status: 'in_force', inForce: '2006-07-13', selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'MPCEPA', short: 'MPCEPA', name: 'Malaysia–Pakistan Closer Economic Partnership Agreement', partners: ['Pakistan'], proof: 'Form MPCEPA', issuer: ISSUER, status: 'in_force', inForce: '2008-01-01', selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'MNZFTA', short: 'MNZFTA', name: 'Malaysia–New Zealand Free Trade Agreement', partners: ['New Zealand'], proof: 'Declaration of Origin by the exporter', issuer: 'Made out by the exporter; no government-issued form', status: 'in_force', inForce: '2010-08-01', selfCertification: 'Yes. The proof of origin is the exporter\'s own declaration.', url: FTA_PORTAL },
  { code: 'MICECA', short: 'MICECA', name: 'Malaysia–India Comprehensive Economic Cooperation Agreement', partners: ['India'], proof: 'Form MICECA', issuer: ISSUER, status: 'in_force', inForce: '2011-07-01', selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'MCFTA', short: 'MCFTA', name: 'Malaysia–Chile Free Trade Agreement', partners: ['Chile'], proof: 'Form MCFTA', issuer: ISSUER, status: 'in_force', inForce: '2012-02-25', selfCertification: 'None found for this ruleset.', url: FTA_PORTAL },
  { code: 'MAFTA', short: 'MAFTA', name: 'Malaysia–Australia Free Trade Agreement', partners: ['Australia'], proof: 'Declaration of Origin', issuer: 'Made out by the exporter or producer', status: 'in_force', inForce: '2013-01-01', selfCertification: 'Yes. The proof of origin is a declaration of origin.', url: FTA_PORTAL },
  { code: 'MTFTA', short: 'MTFTA', name: 'Malaysia–Türkiye Free Trade Agreement', partners: ['Türkiye'], proof: 'Form MTFTA', issuer: ISSUER, status: 'in_force', inForce: '2015-08-01', selfCertification: 'None found for this ruleset.', note: 'Expansion protocol in force from 1 August 2024.', url: FTA_PORTAL },
  { code: 'MYUAECEPA', short: 'MY–UAE CEPA', name: 'Malaysia–United Arab Emirates Comprehensive Economic Partnership Agreement', partners: ['United Arab Emirates'], proof: 'Form MY-UAE (CEPA)', issuer: ISSUER, status: 'in_force', inForce: '2025-10-01', selfCertification: 'Not verified for this ruleset.', url: 'https://www.miti.gov.my/miti/resources/Preferential%20Certificate%20of%20Origin/Announcement/Notice_MY_UAE_CEPA_2025.pdf' },
  { code: 'D8PTA', short: 'D-8 PTA', name: 'Developing-8 Preferential Trade Agreement (partial scope)', partners: ['Iran', 'Nigeria', 'Türkiye'], proof: 'Form D-8', issuer: ISSUER, status: 'in_force', inForce: '2023-10-01', selfCertification: 'None found for this ruleset.',
    note: 'Partial-scope agreement. MITI announced it as initially usable for Iran, Nigeria and Türkiye; exports to Iran also need sanctions and strategic-trade screening.', url: FTA_PORTAL },
  { code: 'TPSOIC', short: 'TPS-OIC', name: 'Trade Preferential System among the Member States of the OIC (partial scope)', partners: [], proof: 'Form TPS-OIC', issuer: ISSUER, status: 'in_force', inForce: null, selfCertification: 'None found for this ruleset.',
    note: 'Participating states are not listed in this ruleset. Confirm with MITI whether the destination takes part before relying on it.', url: FTA_PORTAL },

  // Signed or concluded but NOT usable for a preferential claim yet.
  { code: 'MEEPA', short: 'MEEPA', name: 'Malaysia–EFTA Economic Partnership Agreement', partners: ['Iceland', 'Liechtenstein', 'Norway', 'Switzerland'], proof: 'Not available', issuer: '—', status: 'not_in_force', inForce: null, selfCertification: '—', note: 'Signed 23 June 2025; ratification pending.', url: 'https://www.efta.int/trade-relations/free-trade-network/malaysia' },
  { code: 'MKFTA', short: 'Malaysia–Korea FTA', name: 'Malaysia–Korea Free Trade Agreement', partners: ['Korea (South)'], proof: 'Not available', issuer: '—', status: 'not_in_force', inForce: null, selfCertification: '—', note: 'Negotiations concluded 27 October 2025; not signed or in force. Use AKFTA or RCEP.', url: FTA_PORTAL }
]

export const agreementByCode = code => AGREEMENTS.find(agreement => agreement.code === code) || null
export const PREFERENTIAL_CODES = AGREEMENTS.map(agreement => agreement.code)
export const NON_PREFERENTIAL = 'NON_PREFERENTIAL'
export const ORIGIN_CLAIM_CODES = ['', NON_PREFERENTIAL, ...PREFERENTIAL_CODES]
export const isPreferentialClaim = code => PREFERENTIAL_CODES.includes(code)

/** Agreements in force that list the destination as a partner. */
export const agreementsFor = destination => AGREEMENTS.filter(agreement => agreement.status === 'in_force' && agreement.partners.includes(destination))

// Chambers and associations that issue non-preferential certificates of origin are filled in from the legal register.
export const ORIGIN_CLAIM_LABELS = Object.fromEntries([['', 'No certificate of origin'], [NON_PREFERENTIAL, 'Non-preferential certificate of origin'], ...AGREEMENTS.map(agreement => [agreement.code, `${agreement.short} (${agreement.proof})`])])
