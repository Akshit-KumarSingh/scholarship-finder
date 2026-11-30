// bcryptjs = the bcrypt algorithm in plain JavaScript, so `npm install` needs
// no C++ build tools on Windows. Same hashes as native bcrypt.
import bcrypt from "bcryptjs";

const COST = 12; // ~250 ms per hash: slow on purpose, to make guessing expensive

export const hashPassword = (plain) => bcrypt.hash(plain, COST);
export const checkPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Compared against when the email doesn't exist, so a wrong email and a wrong
// password take the same time (an attacker can't time which emails are real).
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", COST);
