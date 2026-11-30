/**
 * Creates the first superadmin. Run it on your own machine; there is no
 * website route that can create admins.
 *
 *   node scripts/create-superadmin.js --email you@example.com --name "Your Name"
 *
 * It asks for the password (hidden while you type). No passwords live in the
 * code or in .env.
 *
 *   --promote   the email already has an account: make it superadmin
 *               (keeps its password)
 *   --add       a superadmin already exists and you really want another one
 *
 * For scripts/CI only: SUPERADMIN_PASSWORD=... skips the prompt.
 */
import readline from "node:readline";
import { stdin, stdout } from "node:process";
import { assertConfig } from "../lib/config.js";
import { users, closeDb } from "../lib/db.js";
import { makeUserStore } from "../lib/users.js";
import { RegisterSchema, describeError } from "../lib/validate.js";
import { hashPassword } from "../lib/auth/password.js";

assertConfig();

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(n);
  return i === -1 ? undefined : args[i + 1];
};
const email = flag("--email") || process.env.SUPERADMIN_EMAIL;
const name = flag("--name") || "Superadmin";

const fail = async (msg) => {
  console.error(`\n${msg}\n`);
  await closeDb();
  process.exit(1);
};

if (!email) await fail('Usage: node scripts/create-superadmin.js --email you@example.com --name "Your Name"');

// Hidden password prompt: what you type is not shown.
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => {
      if (!muted || s.includes(question)) stdout.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

const store = makeUserStore(users);
await store.ensureIndexes();
const col = await users();

const existingSuper = await col.findOne({ role: "superadmin" });
if (existingSuper && !args.includes("--add")) {
  await fail(
    `A superadmin already exists (${existingSuper.email}).\n` +
      "Nothing was changed. If you really want another one, run again with --add.",
  );
}

const already = await store.findByEmail(email);
if (already) {
  if (!args.includes("--promote")) {
    await fail(
      `${already.email} already has an account (role: ${already.role}).\n` +
        "To make that account superadmin (keeping its password), run again with --promote.",
    );
  }
  if (already.role === "superadmin") await fail(`${already.email} is already a superadmin. Nothing to do.`);
  await col.updateOne(
    { _id: already._id },
    {
      $set: { role: "superadmin" },
      $inc: { tokenVersion: 1 },
      $push: { roleHistory: { from: already.role, to: "superadmin", by: "create-superadmin script", at: new Date() } },
    },
  );
  console.log(`\n${already.email} is now a superadmin. They need to log in again.\n`);
  await closeDb();
  process.exit(0);
}

let password = process.env.SUPERADMIN_PASSWORD;
if (!password) {
  if (!stdin.isTTY) await fail("No terminal to type a password into. Set SUPERADMIN_PASSWORD for this one command.");
  password = await askHidden("Password (min 8 characters, hidden): ");
  const again = await askHidden("Type it again: ");
  if (password !== again) await fail("The two passwords don't match. Nothing was changed.");
}

const parsed = RegisterSchema.safeParse({ name, email, password });
if (!parsed.success) await fail(describeError(parsed.error));

try {
  const user = await store.create({
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash: await hashPassword(parsed.data.password),
    role: "superadmin",
  });
  console.log(`\nSuperadmin created: ${user.email}\nLog in on the website with this email and password.\n`);
} catch (e) {
  await fail(e.message);
}
await closeDb();
