/** Refus attendu, dont le message est montré tel quel à la personne. */
export class Refus extends Error {
  constructor(message, code = 400) { super(message); this.code = code; }
}
