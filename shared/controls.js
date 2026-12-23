// Goods-control regimes and HS-heading indicators.
//
// A "control" is a licensing or permit regime that attaches to a kind of goods (palm oil, timber, pharmaceuticals…).
// Each product line can carry an explicit answer per control ('yes' | 'no'); an absent answer means "not yet checked".
// HS prefixes are INDICATORS, not legal determinations:
//   strong – the heading is specific to the regime (HS 1511 is palm oil), so the rule applies unless a reviewer overrides it;
//   weak   – the heading only sometimes falls under the regime, so the rule stays "unknown" until the exporter answers.
// Prefixes use HS 2022 digits without punctuation. Deterministic configuration; no network, no AI.

const digits = value => String(value ?? '').replace(/[.\s-]/g, '')
const hsOk = value => /^\d{6,10}$/.test(digits(value))

export const CONTROL_GROUPS = {
  commodity: 'Commodity boards',
  agriculture: 'Plants, animals and food',
  health: 'Health products and chemicals',
  environment: 'Environment',
  security: 'Security and strategic',
  resources: 'Minerals and energy',
  culture: 'Heritage and biological resources',
  fiscal: 'Duties and excise'
}

export const CONTROLS = [
  // ----- commodity boards -----
  { id: 'palm_oil', group: 'commodity', label: 'Palm oil or oil-palm product', question: 'Is this line palm oil, palm kernel oil, palm kernels, palm kernel cake, palm fatty acids, palm-based oleochemicals or oil-palm planting material?', ruleId: 'MY-MPOB-PALM-OIL',
    hs: { strong: ['1511', '151321', '151329', '120710', '230660'], weak: ['1516', '1517', '1518', '120799', '060220', '382311', '382312', '382319', '382370', '3826', '291570'] } },
  { id: 'rubber', group: 'commodity', label: 'Rubber or rubber gloves', question: 'Is this line natural or synthetic rubber in primary forms, compounded or unvulcanised rubber, or rubber gloves?', ruleId: 'MY-LGM-RUBBER',
    hs: { strong: ['4001', '4002', '4005', '4006', '401512', '401519'], weak: ['4003', '4004'] } },
  { id: 'timber', group: 'commodity', label: 'Timber, timber product, bamboo or rattan', question: 'Is this line logs, sawn timber, veneer, plywood, board, mouldings, joinery, wooden packaging or another timber product, bamboo or rattan?', ruleId: 'MY-MTIB-TIMBER',
    hs: { strong: ['4401', '4402', '4403', '4404', '4405', '4406', '4407', '4408', '4409', '4410', '4411', '4412', '4413', '4414', '4415', '4416', '4417', '4418', '4419', '4421', '140110', '140120'], weak: ['4420', '940610'] } },
  { id: 'cocoa', group: 'commodity', label: 'Cocoa beans or cocoa product', question: 'Is this line cocoa beans or a semi-finished cocoa product (liquor, butter, cake, powder)?', ruleId: 'MY-LKM-COCOA',
    hs: { strong: ['1801'], weak: ['1802', '1803', '1804', '1805'] } },
  { id: 'pepper', group: 'commodity', label: 'Pepper (Piper nigrum)', question: 'Is this line black or white pepper?', ruleId: 'MY-MPB-PEPPER',
    hs: { strong: ['090411', '090412'], weak: [] } },
  { id: 'pineapple', group: 'commodity', label: 'Pineapple (fresh, frozen or preserved) or pineapple slips', question: 'Is this line fresh, chilled, frozen, canned or otherwise preserved pineapple, pineapple juice, or pineapple slips for planting?', ruleId: 'MY-LPNM-PINEAPPLE',
    hs: { strong: ['080430', '200820'], weak: ['081190', '200941', '200949', '060210'] } },
  { id: 'tobacco_kenaf', group: 'commodity', label: 'Kenaf or tobacco leaf', question: 'Is this line kenaf, a kenaf product or unmanufactured tobacco?', ruleId: 'MY-LKTN-TOBACCO-KENAF',
    hs: { strong: [], weak: ['5303', '2401'] } },
  { id: 'rice_padi', group: 'commodity', label: 'Rice, padi or rice product', question: 'Is this line rice or padi, rice flour, rice vermicelli or noodles, or rice bran?', ruleId: 'MY-PADI-RICE',
    hs: { strong: ['1006'], weak: ['110290', '110319', '110320', '1902', '230240'] } },
  { id: 'controlled_supplies', group: 'commodity', label: 'Controlled goods (sugar, wheat flour, cement, fuel, cooking oil, face masks)', question: 'Is this line sugar, wheat flour, cement or clinker, diesel, RON95 petrol, liquefied petroleum gas, a face mask, or pure palm cooking oil in polybags?', ruleId: 'MY-CONTROLLED-SUPPLIES',
    hs: { strong: ['1701', '110100', '252310', '252321', '252329'], weak: ['1702', '271012', '271019', '2711', '290110', '630790', '151190'] } },

  // ----- plants, animals, food -----
  { id: 'animal_products', group: 'agriculture', label: 'Live animals or animal products', question: 'Is this line a live animal, meat, dairy, eggs, edible bird\'s nest, a raw hide, skin, wool or animal hair, gelatine, or another animal product?', ruleId: 'MY-DVS-ANIMAL-PRODUCTS',
    hs: { strong: ['01', '02', '04', '05'], weak: ['1501', '1502', '1503', '1505', '1506', '1601', '1602', '1603', '4101', '4102', '4103', '4104', '4105', '4106', '4107', '4112', '4113', '4301', '4302', '5101', '5102', '5103', '5104', '5105', '2301', '3101', '3502', '3503', '960200'] } },
  { id: 'fish', group: 'agriculture', label: 'Fish or fishery products', question: 'Is this line live fish, fish, crustaceans, molluscs or a fishery product (the Order also lists pearls here)?', ruleId: 'MY-FISHERIES',
    hs: { strong: ['03', '1604', '1605'], weak: ['051191', '230120', '1504', '7101', '711610'] } },
  { id: 'fresh_produce', group: 'agriculture', label: 'Fresh flowers, vegetables, fruit, coconuts, unroasted coffee, ginger, turmeric, nutmeg, groundnuts or sugar cane', question: 'Is this line fresh cut flowers (more than 5 kg per consignment), or fresh, chilled or frozen vegetables or fruit, coconuts, unroasted coffee, ginger, turmeric, nutmeg or raw groundnuts (more than 3 kg per consignment), or sugar cane (more than 20 kg)?', ruleId: 'MY-FAMA-FRESH-PRODUCE',
    hs: { strong: ['0603', '0701', '0702', '0703', '0704', '0705', '0706', '0707', '0708', '0709', '0710', '0714', '080119', '0803', '080410', '080440', '080450', '0805', '080610', '0807', '0808', '0809', '0810', '081110', '081120', '081190', '090111', '090112', '090811', '091011', '091030', '091091', '091099', '121293'], weak: ['1202'] } },
  { id: 'wildlife_cites', group: 'agriculture', label: 'Wildlife or CITES-listed species', question: 'Does this line contain a protected or CITES-listed animal or plant species, or a part or derivative of one (for example agarwood, ramin, reptile skin, coral, orchids)?', ruleId: 'MY-CITES-WILDLIFE',
    hs: { strong: ['0507', '0508'], weak: ['0106', '0301', '0602', '1211', '3301', '4103', '4106', '4113', '4303', '4403', '4407', '9601'] } },

  // ----- health products and chemicals -----
  { id: 'pharma_cosmetics', group: 'health', label: 'Pharmaceutical, traditional medicine, supplement or cosmetic', question: 'Is this line a medicine, traditional or herbal medicine, health supplement or cosmetic?', ruleId: 'MY-NPRA-PHARMA-COSMETICS',
    hs: { strong: ['3003', '3004'], weak: ['3001', '3002', '3006', '2936', '2937', '2941', '3303', '3304', '3305', '3306', '3307', '210690'] } },
  // Strong prefixes are the subheadings printed in the Second Schedule of the Prohibition of Exports Order for precursor chemicals and mercury.
  { id: 'poisons_drugs_precursors', group: 'health', label: 'Poison, psychotropic substance, dangerous drug, precursor chemical or mercury', question: 'Is this line a psychotropic substance, a dangerous drug, a precursor chemical (for example acetone, toluene, sulphuric or hydrochloric acid, acetic anhydride, ephedrine, potassium permanganate), or mercury or a mercury compound?', ruleId: 'MY-POISONS-DRUGS-PRECURSORS',
    hs: { strong: ['130211', '293911', '293919', '291524', '291411', '291412', '291431', '290911', '280610', '2807', '284161', '290230', '292640', '292243', '292423', '291634', '293941', '293942', '293944', '293961', '293962', '293963', '293291', '293292', '293293', '293294', '293332', '293336', '293337', '300341', '300342', '300441', '300442', '280540', '2852'],
      weak: ['121130', '121140', '1302', '2939', '291590', '291830', '291899', '292429', '293299', '293334', '293339', '284390', '300640'] } },
  { id: 'medical_device', group: 'health', label: 'Medical device', question: 'Is this line a medical device (including medical or surgical gloves, syringes, diagnostic kits, implants)?', ruleId: 'MY-MEDICAL-DEVICE',
    hs: { strong: ['401512', '9018', '9021'], weak: ['401519', '3005', '3006', '3822', '9019', '9020', '9022', '902511', '9402'] } },
  { id: 'pesticides', group: 'health', label: 'Pesticide', question: 'Is this line a pesticide, herbicide, fungicide or rodenticide, as a technical grade or a formulated product?', ruleId: 'MY-PESTICIDES',
    hs: { strong: ['380852'], weak: ['3808', '290381', '290382', '290891', '291040', '293296'] } },
  { id: 'cwc_chemicals', group: 'security', label: 'Chemical Weapons Convention scheduled chemical', question: 'Is this line a chemical listed in Schedule 1, 2 or 3 of the Chemical Weapons Convention?', ruleId: 'MY-CWC-CHEMICALS',
    hs: { strong: [], weak: ['2811', '2812', '2904', '290519', '2918', '2920', '2921', '2922', '2929', '2930', '2931', '3002'] } },

  // ----- environment -----
  { id: 'scheduled_waste', group: 'environment', label: 'Scheduled waste, e-waste or used electrical equipment', question: 'Is this line waste or residue, electrical or electronic waste, or a used television, washing machine, clothes dryer, refrigerator, air-conditioner, computer or mobile phone?', ruleId: 'MY-SCHEDULED-WASTE',
    hs: { strong: ['3825', '8549', '2619', '2620', '2621', '271091'], weak: ['2618', '3915', '4004', '7001', '8548', '271099', '8528', '8450', '8418', '8415', '8471', '851713', '851714', '842112', '851679'] } },
  { id: 'scrap_recovered', group: 'environment', label: 'Metal scrap or recovered paper', question: 'Is this line waste or scrap of iron, steel, copper, nickel, aluminium, lead or zinc, or recovered (waste) paper or paperboard?', ruleId: 'MY-MITI-SCRAP',
    hs: { strong: ['7204', '7404', '7503', '7602', '7802', '7902', '4707'], weak: [] } },
  { id: 'ods_hfc', group: 'environment', label: 'HCFC or HFC refrigerant gas', question: 'Is this line a hydrochlorofluorocarbon (HCFC), a hydrofluorocarbon (HFC), or a blend containing one (for example refrigerant gas)?', ruleId: 'MY-ODS-HFC',
    hs: { strong: ['290341', '290342', '290343', '290344', '290345', '290346', '290347', '290348', '290349', '290371', '290372', '290373', '290374', '290375', '290379', '382751', '382759', '382761', '382762', '382763', '382764', '382765', '382768', '382769'], weak: ['290378', '3827'] } },

  // ----- security and strategic -----
  { id: 'radioactive', group: 'security', label: 'Radioactive or nuclear material, or irradiating apparatus', question: 'Is this line radioactive material, nuclear material, an X-ray or other irradiating apparatus, or an alarm device containing a radioactive substance?', ruleId: 'MY-RADIOACTIVE-NUCLEAR',
    hs: { strong: ['2844', '2845', '9022'], weak: ['8401', '853110', '2612'] } },
  { id: 'arms_explosives', group: 'security', label: 'Arms, ammunition, explosives, fireworks or military-pattern clothing', question: 'Is this line a firearm, part, ammunition, paintball marker, stun gun, explosive, detonator or firework, or clothing or gear with Malaysian Armed Forces camouflage or insignia?', ruleId: 'MY-ARMS-EXPLOSIVES',
    hs: { strong: ['9301', '9302', '9303', '9304', '9305', '930629', '930630', '3601', '3602', '3603', '3604'], weak: ['9306', '9307', '8710', '3605'] } },
  { id: 'rough_diamonds', group: 'security', label: 'Rough diamonds', question: 'Is this line rough (unworked or simply sawn) diamonds?', ruleId: 'MY-KIMBERLEY-DIAMONDS',
    hs: { strong: ['710210', '710221', '710231'], weak: [] } },

  // ----- minerals and energy -----
  // Chapter 25 except salt, sulphur, cement and natural borates; chapter 26 except slag, ash and residues (those are scheduled waste).
  { id: 'minerals_sand', group: 'resources', label: 'Mineral, ore, coal, rare earth, sand or rock material', question: 'Is this line a mineral, an ore or concentrate, coal, lignite, peat or coke, a rare-earth metal or compound, sand, gravel or other rock material, or tin slag?', ruleId: 'MY-MINERALS-SAND',
    hs: { strong: ['25', '26', '2701', '2702', '2703', '2704', '280530', '2846'], weak: ['262099'], exclude: ['2501', '2503', '2523', '2528', '2618', '2619', '2620', '2621'] } },

  // ----- heritage and biological resources -----
  { id: 'heritage', group: 'culture', label: 'Antiquity or heritage item', question: 'Is this line an antique, an archaeological object or another item that may be a heritage item?', ruleId: 'MY-HERITAGE-ANTIQUITIES',
    hs: { strong: ['9705', '9706'], weak: ['9701', '9702', '9703', '9704'] } },
  { id: 'biological_materials', group: 'culture', label: 'Pathogen, human tissue, living modified organism or biological resource', question: 'Is this line a pathogen, human tissue or specimen, a living modified organism, or a biological resource collected for research or commercialisation?', ruleId: 'MY-BIOLOGICAL-MATERIALS',
    hs: { strong: ['300212', '300249', '300251', '300259', '300290'], weak: ['3001', '3002', '0511', '3821'] } },

  // ----- duties and excise -----
  { id: 'excise_goods', group: 'fiscal', label: 'Excisable goods (alcohol, tobacco products, vape liquids)', question: 'Is this line an alcoholic beverage, a manufactured tobacco product or an e-cigarette liquid?', ruleId: 'MY-EXCISE-GOODS',
    hs: { strong: ['2203', '2204', '2205', '2206', '2208', '2402', '2403', '2404'], weak: ['2207'] } }
]

export const CONTROL_IDS = CONTROLS.map(control => control.id)
export const controlById = id => CONTROLS.find(control => control.id === id)
export const CONTROL_ANSWERS = ['yes', 'no']

// ----- indicators for shipment-level questions and destination regimes (not per-line controls) -----
export const HS_INDICATORS = {
  // Goods under MAQIS control: the Prohibition of Exports Order asks for a MAQIS export permit for animals and animal products
  // and MAQIS inspection for plants and plant products (HS chapters 01 to 14); other chapters only sometimes.
  plantOrAnimal: { strong: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14'], weak: ['15', '16', '17', '18', '19', '20', '21', '23', '2401', '3101', '3502', '3503', '4401', '4403', '4407', '5001', '5101', '5201', '5301'] },
  // Food for human consumption (health certificate, halal claim, importing-country food registration).
  food: { strong: ['02', '03', '04', '07', '08', '09', '10', '11', '15', '16', '17', '18', '19', '20', '21', '22'], weak: ['05', '12', '13', '23', '2501', '3502'] },
  // Goods that are dangerous goods for transport, or commonly are.
  dangerousGoods: { strong: ['850650', '850760', '36', '2844', '2709', '271111', '271112', '271113', '280410', '280440'], weak: ['28', '29', '3808', '3813', '2710', '2711', '2207', '2208', '3208', '3209', '3210', '3214', '3301', '3303', '3305', '3307', '3402', '3506', '3814', '3824', '3906', '8506', '8507', '841810', '842410', '9304', '9306', '9613', '330499', '3403', '851310', '871160', '8703'] },
  // Headings where Strategic Items List categories are commonly found. Classification follows the item description, not the HS code.
  strategic: { strong: [], weak: ['2804', '2805', '2844', '2845', '3801', '6815', '6903', '7019', '8108', '8109', '8112', '8401', '8411', '8412', '8413', '8414', '8419', '8421', '8456', '8457', '8458', '8459', '8460', '8461', '8462', '8463', '8464', '8465', '8466', '8471', '8473', '8479', '8486', '8501', '8504', '8514', '8515', '8517', '8523', '8525', '8526', '8529', '8532', '8533', '8534', '8536', '8541', '8542', '8543', '8802', '8805', '8806', '8807', '9005', '9006', '9011', '9012', '9013', '9014', '9015', '9022', '9024', '9026', '9027', '9030', '9031', '9032', '93'] },
  // Export duty: headings where column 6 of the Customs Duties Order 2025 [P.U.(A) 384/2025] shows a non-zero rate
  // (found by an automated scan of the Order). Strong = the rate covers the whole heading or subheading as scanned;
  // weak = only some 10-digit lines under the prefix carry a rate.
  exportDuty: { strong: ['151110', '2709', '4403', '7204', '7404', '7405', '7602', '7802', '120710', '0102', '010420'], weak: ['1511', '151321', '151329', '151620', '0106', '060290', '120799', '120999', '140120', '2620', '2621', '400130', '6807', '6808', '7106', '7107', '7108', '7109', '7110', '7111', '7112', '7401', '7402', '7403', '7501', '7502', '780199', '7901'] },
  // Substances whose export is absolutely prohibited (First Schedule of the Prohibition of Exports Order). The Schedule lists
  // substances by name, not by tariff code: these HS 2022 subheadings were assigned by TradeGrid and are indicative only.
  absolutelyProhibited: { strong: ['252410', '291910', '382482', '382483', '290314', '290376', '290377', '382711', '382713', '382720'], weak: ['252490', '382712', '382714', '271091'] },
  // EU Deforestation Regulation (EU) 2023/1115, Annex I relevant products (indicative).
  eudr: { strong: ['1511', '120710', '151321', '151329', '230660', '4001', '4005', '4006', '4007', '4008', '4010', '4011', '4012', '4013', '4015', '4016', '4017', '44', '1801', '1802', '1803', '1804', '1805', '1806', '0901', '1201', '120810', '1507', '2304', '010221', '010229', '0201', '0202', '4101', '4104', '4107'], weak: ['47', '48', '49', '9401', '940330', '940340', '940350', '940360', '940391', '940610', '291570', '291590', '382311', '382312', '382319', '382370', '290545', '160250', '020610', '020622', '020629'] },
  // EU Carbon Border Adjustment Mechanism (EU) 2023/956, Annex I goods (indicative).
  cbam: { strong: ['2523', '2716', '2808', '2814', '283421', '3102', '3105', '7201', '7203', '7205', '7206', '7207', '7208', '7209', '7210', '7211', '7212', '7213', '7214', '7215', '7216', '7217', '7218', '7219', '7220', '7221', '7222', '7223', '7224', '7225', '7226', '7227', '7228', '7229', '7301', '7302', '7303', '7304', '7305', '7306', '7307', '7308', '7309', '7310', '7311', '7318', '7326', '7601', '7603', '7604', '7605', '7606', '7607', '7608', '7609', '7610', '7611', '7612', '7613', '7614', '7616', '280410', '260112'], weak: ['2507', '7202'] }
}

const match = (code, list) => list.filter(prefix => code.startsWith(prefix)).sort((a, b) => b.length - a.length)[0] || null

/** Strength of an HS indicator for a normalised code: 'strong' | 'weak' | null, with the matching prefix. */
export function indicator(hsCode, table) {
  if (!hsOk(hsCode)) return null
  const code = digits(hsCode)
  // An exclusion removes any less specific match ("chapter 26 excluding 26.20"); a more specific prefix still counts.
  const excluded = match(code, table.exclude || [])
  const allowed = prefix => (prefix && (!excluded || prefix.length > excluded.length) ? prefix : null)
  const strong = allowed(match(code, table.strong || []))
  const weak = allowed(match(code, table.weak || []))
  // The most specific prefix wins; on equal length the strong indicator wins.
  if (strong && (!weak || strong.length >= weak.length)) return { strength: 'strong', prefix: strong }
  if (weak) return { strength: 'weak', prefix: weak }
  return null
}

/** Every control regime indicated by an HS code: [{ controlId, label, strength, prefix }]. */
export function hsControlHints(hsCode) {
  if (!hsOk(hsCode)) return []
  return CONTROLS.map(control => {
    const hit = indicator(hsCode, control.hs)
    return hit ? { controlId: control.id, label: control.label, ruleId: control.ruleId, strength: hit.strength, prefix: hit.prefix } : null
  }).filter(Boolean)
}

export const formatHs = prefix => (prefix.length <= 2 ? `chapter ${prefix}` : prefix.length <= 4 ? `heading ${prefix}` : `subheading ${prefix.slice(0, 4)}.${prefix.slice(4)}`)

/**
 * Per-line state for one control: { state: 'yes' | 'no' | 'indicated' | 'suggested' | 'no_hs' | 'clear', prefix }.
 *   yes       – the exporter declared the control applies
 *   no        – the exporter declared it does not apply
 *   indicated – strong HS indicator, no answer
 *   suggested – weak HS indicator, no answer
 *   no_hs     – no valid HS code and no answer, so nothing can be inferred
 *   clear     – valid HS code, no indicator, no answer
 */
export function lineControlState(product, controlId) {
  const control = controlById(controlId)
  const answer = product?.screening?.controls?.[controlId]
  const hit = control ? indicator(product?.hsCode, control.hs) : null
  if (answer === 'yes') return { state: 'yes', prefix: hit?.prefix || null }
  if (answer === 'no') return { state: 'no', prefix: hit?.prefix || null, contradicts: hit?.strength === 'strong' }
  if (!hsOk(product?.hsCode)) return { state: 'no_hs', prefix: null }
  if (hit) return { state: hit.strength === 'strong' ? 'indicated' : 'suggested', prefix: hit.prefix }
  return { state: 'clear', prefix: null }
}
