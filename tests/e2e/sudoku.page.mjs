export class SudokuPage {
  constructor(page) {
    this.page = page;
    this.board = page.getByRole('group', { name: '9 by 9 Sudoku board' });
    this.notes = page.getByRole('button', { name: 'Notes mode', exact: true });
    this.undo = page.getByRole('button', { name: 'Undo', exact: true });
    this.redo = page.getByRole('button', { name: 'Redo', exact: true });
    this.saveExit = page.getByRole('button', { name: 'Save and take a break' });
    this.resume = page.getByRole('button', { name: 'Resume game' });
  }
  async start(puzzle) {
    await this.page.goto('/#library');
    await this.page.getByRole('button', { name: 'Easy', exact: true }).click();
    await this.page.getByRole('button').filter({ has: this.page.getByRole('heading', { name: puzzle.title, exact: true }) }).click();
  }
  cell(index) { return this.board.getByRole('button', { name: new RegExp(`^Row ${Math.floor(index / 9) + 1}, column ${index % 9 + 1},`) }); }
  number(n) { return this.page.getByRole('button', { name: `Number ${n}`, exact: true }); }
  async register(email) {
    await this.page.getByRole('button', { name: 'My account', exact: true }).click();
    await this.page.getByRole('button', { name: 'First time? Create your account' }).click();
    await this.page.getByLabel('Your name', { exact: true }).fill('Test Player');
    await this.page.getByLabel('Email', { exact: true }).fill(email);
    await this.page.getByLabel('Password', { exact: true }).fill('long-test-password-123');
    await this.page.getByRole('button', { name: 'Create my account', exact: true }).click();
  }
}
