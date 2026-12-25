import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function upsertUser(
  email: string,
  displayName: string,
  preferredLanguages: string[],
  activeLanguage: string,
) {
  const passwordHash = await bcrypt.hash("Password123!", 12);
  return prisma.user.upsert({
    where: { email },
    update: { displayName, passwordHash, preferredLanguages, activeLanguage },
    create: { email, displayName, passwordHash, preferredLanguages, activeLanguage },
  });
}

async function main() {
  const alice = await upsertUser("alice@example.com", "Alice", ["en"], "en");
  const bob = await upsertUser("bob@example.com", "Bob", ["hi"], "hi");
  console.log(`Seeded ${alice.email} and ${bob.email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
