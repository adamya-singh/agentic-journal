/** A refusal in plain words, with the HTTP status the API answers it with. */
export class PracticeError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
