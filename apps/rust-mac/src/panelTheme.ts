// Ink colours are used on paper, field, tile or inset. Filled controls have
// their own ink to keep the text legible when the selection turns gold.
export const paperPanel = {
  ledger: 'ledger.png', base: 'F9F1E1', ink: '143C37', muted: '435F56', accent: '794C23',
  field: 'EFE4CD', rim: 'D9BF8F', tile: 'EADDC1', inset: 'FFFAED', self: 'D5E5D1',
  last: 'F2CC83', lastInk: '543309', winner: '865115', gold: 'B17A28',
  jade: '146352', red: 'A43624', selected: '146352', selectedInk: 'FFF4D8',
  off: '999789', unearned: '695D47', border: 'B99760', primary: 'dark',
};
export const nightPanel: typeof paperPanel = {
  ledger: 'ledger-night.png', base: '0B2A2B', ink: 'FFF2D7', muted: 'B6CCC2', accent: 'F2CA7E',
  field: '123839', rim: '695E43', tile: '1B4442', inset: '0A2627', self: '1E4B42',
  last: 'E5B970', lastInk: '0A3231', winner: 'F6D28F', gold: 'D4A753',
  jade: '99E2C8', red: 'FFAC93', selected: 'E5B970', selectedInk: '0A3231',
  off: '4E6A65', unearned: 'B6CCC2', border: 'AC864B', primary: 'gold',
};

// Pigments of the physical stamps and team ribbons stay constant on either paper.
export const pigment = { seal: 'A43624', jade: '146352', cream: 'FFF3D4', umber: '893B30' };
