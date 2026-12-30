// Static props / scenery: DoomEd thing ID, sprite frames, collision radius (0 = non-solid), and ceiling hang offset.
// Lamps stay fullbright.
const lamp = (type, art, radius = 16) => ({ type, art, radius, lit: true });
const solid = (type, art, radius = 16) => ({ type, art, radius });
const hanging = (type, art, hangs, radius = 0) => ({ type, art, radius, hangs });
const flat = (type, art) => ({ type, art, radius: 0 });

export const DECORATIONS = {
  colu: lamp(2028, 'COLUA'), cand: lamp(34, 'CANDA', 0), cbra: lamp(35, 'CBRAA'),
  tblu: lamp(44, 'TBLUABCD'), tgrn: lamp(45, 'TGRNABCD'), tred: lamp(46, 'TREDABCD'), smbt: lamp(55, 'SMBTABCD'), smgt: lamp(56, 'SMGTABCD'), smrt: lamp(57, 'SMRTABCD'),
  tlmp: lamp(85, 'TLMPABCD'), tlp2: lamp(86, 'TLP2ABCD'), fcan: lamp(70, 'FCANABC', 10), ceye: lamp(41, 'CEYEABC'), fsku: lamp(42, 'FSKUABC'),
  elec: solid(48, 'ELECA'), col1: solid(30, 'COL1A'), col2: solid(31, 'COL2A'), col3: solid(32, 'COL3A'), col4: solid(33, 'COL4A'), col5: solid(36, 'COL5AB'), col6: solid(37, 'COL6A'),
  tre1: solid(43, 'TRE1A'), tre2: solid(54, 'TRE2A', 32), smit: solid(47, 'SMITA'),
  pol1: solid(25, 'POL1A'), pol6: solid(26, 'POL6AB'), pol4: solid(27, 'POL4A'), pol2: solid(28, 'POL2A'), pol3: lamp(29, 'POL3AB'),
  gor1: hanging(49, 'GOR1ABC', 68, 16), gor2: hanging(50, 'GOR2A', 84, 16), gor3: hanging(51, 'GOR3A', 84, 16), gor4: hanging(52, 'GOR4A', 68, 16), gor5: hanging(53, 'GOR5A', 52, 16),
  gor2free: hanging(59, 'GOR2A', 84), gor4free: hanging(60, 'GOR4A', 68), gor3free: hanging(61, 'GOR3A', 84), gor5free: hanging(62, 'GOR5A', 52), gor1free: hanging(63, 'GOR1ABC', 68),
  hdb1: hanging(73, 'HDB1A', 88, 16), hdb2: hanging(74, 'HDB2A', 88, 16), hdb3: hanging(75, 'HDB3A', 64, 16), hdb4: hanging(76, 'HDB4A', 64, 16), hdb5: hanging(77, 'HDB5A', 64, 16), hdb6: hanging(78, 'HDB6A', 64, 16),
  deadgibs: flat(10, 'PLAYW'), deadgibs2: flat(12, 'PLAYW'), deadplayer: flat(15, 'PLAYN'), deadzombie: flat(18, 'POSSL'), deadsergeant: flat(19, 'SPOSL'), deadimp: flat(20, 'TROOM'), deaddemon: flat(21, 'SARGN'), deadcacodemon: flat(22, 'HEADL'), deadlostsoul: flat(23, 'SKULK'),
  pol5: flat(24, 'POL5A'), pob1: flat(79, 'POB1A'), pob2: flat(80, 'POB2A'), brs1: flat(81, 'BRS1A'),
};
