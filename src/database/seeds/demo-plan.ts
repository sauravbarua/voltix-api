export type DemoOrderStatus = 'DELIVERED' | 'SHIPPED' | 'PAID' | 'CANCELLED' | 'EXPIRED';

export interface DemoOrderPlan {
  /** Position of the customer, in the order of their email. */
  customer: number;
  /** The idempotency key: a second seed run finds the order again and adds nothing. */
  key: string;
  status: DemoOrderStatus;
  daysAgo: number;
  /** Which products it holds, as slots (see `productIndex`). */
  slots: number[];
}

const LINES_PER_ORDER = 2;
// Dates are old enough that a review written after the delivery is still in the past.
const ORDERS: { status: DemoOrderStatus; daysAgo: number }[] = [
  { status: 'DELIVERED', daysAgo: 80 },
  { status: 'DELIVERED', daysAgo: 55 },
  { status: 'DELIVERED', daysAgo: 30 },
  { status: 'SHIPPED', daysAgo: 6 },
  { status: 'PAID', daysAgo: 1 },
  { status: 'CANCELLED', daysAgo: 20 },
  { status: 'EXPIRED', daysAgo: 12 },
];

/** Seven orders per customer, each with two products: every status, and eight bought products to review. */
export function planDemoOrders(customerCount: number): DemoOrderPlan[] {
  return Array.from({ length: customerCount }, (_, customer) =>
    ORDERS.map((order, index) => ({
      ...order,
      customer,
      key: `demo-seed-${customer}-${index}`,
      slots: Array.from({ length: LINES_PER_ORDER }, (_, line) => index * LINES_PER_ORDER + line),
    })),
  ).flat();
}

const STEPS = [7, 11, 13, 17, 19];
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * The product of a slot. The step is coprime with the number of products, so a customer's fourteen
 * slots are fourteen different products whatever the size of the catalog (from fourteen up), and
 * customers overlap only a little.
 */
export function productIndex(customer: number, slot: number, productCount: number): number {
  const step = STEPS.find((candidate) => gcd(candidate, productCount) === 1) ?? 1;
  return (customer * 13 + slot * step) % productCount;
}

/** Each demo customer reviews the first eight products they paid for. */
export const REVIEWS_PER_CUSTOMER = 8;

export interface DemoReview {
  rating: number;
  title: string;
  body: string;
  hidden: boolean;
}

// Mostly good, a few weak: the shape of a real product page. Positions 7 and 10 are the low ones that get hidden.
const RATINGS = [5, 5, 4, 5, 3, 4, 5, 2, 4, 5, 1, 4, 5, 3, 5, 4, 5, 4, 3, 5];
const HIDDEN_INDEXES = new Set([10, 27]);

const TEXTS: Record<number, { title: string; body: string }[]> = {
  5: [
    {
      title: 'Excellent produit',
      body: "Exactement ce que j'attendais. La qualité est au rendez-vous et la livraison a été rapide.",
    },
    {
      title: 'Je recommande',
      body: "Très satisfait de mon achat, il fonctionne parfaitement depuis les premiers jours d'utilisation.",
    },
    {
      title: 'Parfait',
      body: 'Rien à redire : conforme à la description, bien emballé, et le rapport qualité-prix est excellent.',
    },
  ],
  4: [
    {
      title: 'Très bon produit',
      body: "Dans l'ensemble très bien. Un petit détail pourrait être amélioré, mais je le rachèterais sans hésiter.",
    },
    {
      title: 'Bon rapport qualité-prix',
      body: "Il fait très bien son travail pour ce prix. La finition est correcte et l'utilisation est simple.",
    },
    {
      title: 'Satisfait',
      body: "Conforme à mes attentes. Il manque peut-être un accessoire dans la boîte, mais l'essentiel est là.",
    },
  ],
  3: [
    {
      title: 'Correct sans plus',
      body: "Il fait le travail, mais je m'attendais à mieux pour ce tarif. Rien de grave, rien d'exceptionnel.",
    },
    {
      title: 'Moyen',
      body: "Quelques bons points, mais aussi des défauts qui gâchent un peu l'expérience au quotidien.",
    },
    {
      title: 'Mitigé',
      body: "La première semaine était bien, puis j'ai remarqué des limites. À voir avec le temps.",
    },
  ],
  2: [
    {
      title: 'Décevant',
      body: "Je n'ai pas retrouvé la qualité annoncée. Le produit fonctionne, mais l'expérience reste décevante.",
    },
    {
      title: 'Pas à la hauteur',
      body: 'Trop de petits défauts pour le prix demandé. Je ne le recommande pas vraiment.',
    },
    {
      title: 'Bof',
      body: "Il m'a fallu du temps pour m'y faire, et je ne suis toujours pas convaincu.",
    },
  ],
  1: [
    {
      title: 'À éviter',
      body: "Très déçu : le produit ne correspond pas du tout à ce que j'espérais. Je ne le rachèterai pas.",
    },
    {
      title: 'Mauvaise expérience',
      body: 'Problèmes dès la mise en service. Je suis passé à autre chose.',
    },
    {
      title: 'Déception totale',
      body: 'Rien ne va comme prévu avec ce produit, je regrette mon achat.',
    },
  ],
};

/** The review at a position of the demo: the same position always gives the same review. */
export function demoReview(index: number): DemoReview {
  const rating = RATINGS[index % RATINGS.length];
  const texts = TEXTS[rating];
  return { rating, ...texts[index % texts.length], hidden: HIDDEN_INDEXES.has(index) };
}
