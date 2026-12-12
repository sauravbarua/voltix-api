import { product, type SeedProduct, variant as v } from './seed.types';

const dual = 'Sans fil 2,4 GHz et Bluetooth';

export const gamingHomeProducts: SeedProduct[] = [
  product('Microsoft', 'consoles', 'Xbox Series X', 'La console Xbox la plus puissante.', {}, [
    v(59900, 14, { color: 'Noir', storage: 1000 }),
  ]),
  product('Microsoft', 'consoles', 'Xbox Series S', 'Compacte et entièrement numérique.', {}, [
    v(34900, 23, { color: 'Blanc', storage: 512 }),
    v(39900, 5, { color: 'Noir', storage: 1000 }),
  ]),
  product('ASUS', 'consoles', 'ASUS ROG Ally X', 'Console portable sous Windows.', {}, [
    v(89900, 4, { color: 'Noir', storage: 1000 }),
  ]),
  product('Lenovo', 'consoles', 'Lenovo Legion Go S', 'Vos jeux PC en format portable.', {}, [
    v(59900, 0, { color: 'Blanc', storage: 512 }),
  ]),
  product(
    'Microsoft',
    'manettes',
    'Manette sans fil Xbox',
    'Compatible console et PC.',
    { connectivity: 'Bluetooth' },
    [
      v(5990, 60, { color: 'Noir' }),
      v(5990, 34, { color: 'Blanc' }),
      v(6490, 3, { color: 'Bleu' }),
    ],
  ),
  product(
    'Microsoft',
    'manettes',
    'Manette Xbox Elite Series 2',
    'Manette personnalisable.',
    { connectivity: 'Bluetooth' },
    [v(15990, 8, { color: 'Noir' }, 17990)],
  ),
  product(
    'ASUS',
    'manettes',
    'ASUS ROG Raikiri',
    'Manette filaire avec boutons arrière.',
    { connectivity: 'Filaire' },
    [v(9990, 2, { color: 'Noir' })],
  ),

  product('Apple', 'enceintes-connectees', 'HomePod mini', 'Petite enceinte avec Siri.', {}, [
    v(10900, 26, { color: 'Minuit' }),
    v(10900, 12, { color: 'Blanc' }),
    v(10900, 0, { color: 'Orange' }),
  ]),
  product('Apple', 'enceintes-connectees', 'HomePod', 'Un son ample pour le salon.', {}, [
    v(34900, 5, { color: 'Minuit' }),
  ]),
  product(
    'Apple',
    'box-multimedia',
    'Apple TV 4K',
    'Vos applications et films sur la télévision.',
    {},
    [v(16900, 19, { storage: 64 }), v(18900, 10, { storage: 128 })],
  ),

  product(
    'Apple',
    'souris',
    'Magic Mouse',
    'Souris sans fil à surface tactile.',
    { connectivity: 'Bluetooth' },
    [v(8500, 29, { color: 'Blanc' }), v(9900, 6, { color: 'Noir' })],
  ),
  product(
    'Microsoft',
    'souris',
    'Microsoft Bluetooth Ergonomic Mouse',
    'Une prise en main reposante.',
    { connectivity: 'Bluetooth' },
    [v(4490, 17, { color: 'Noir' }, 5490)],
  ),
  product(
    'ASUS',
    'souris',
    'ASUS ROG Harpe Ace',
    'Souris gaming très légère.',
    { connectivity: dual },
    [v(11990, 9, { color: 'Noir' }, 14990)],
  ),
  product(
    'Apple',
    'claviers',
    'Magic Keyboard',
    'Clavier compact et rechargeable.',
    { connectivity: 'Bluetooth' },
    [v(10900, 21, { color: 'Blanc' })],
  ),
  product(
    'ASUS',
    'claviers',
    'ASUS ROG Strix Scope II',
    'Clavier mécanique pour le jeu.',
    { connectivity: 'Filaire' },
    [v(12990, 4, { color: 'Noir' }, 15990)],
  ),
  product(
    'Apple',
    'chargeurs',
    'Adaptateur secteur USB-C 20 W',
    'Recharge iPhone et iPad.',
    { power: 20 },
    [v(2500, 120)],
  ),
  product(
    'Samsung',
    'chargeurs',
    'Chargeur secteur Samsung 45 W',
    'Charge rapide USB-C.',
    { power: 45 },
    [v(3990, 48, {}, 4990)],
  ),
  product(
    'Lenovo',
    'chargeurs',
    'Chargeur Lenovo USB-C 65 W',
    'Pour portable et smartphone.',
    { power: 65 },
    [v(4990, 1)],
  ),
];
