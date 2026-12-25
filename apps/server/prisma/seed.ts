import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function upsertUser(email: string, displayName: string) {
  const passwordHash = await bcrypt.hash("Password123!", 12);
  return prisma.user.upsert({
    where: { email },
    update: { displayName, passwordHash },
    create: { email, displayName, passwordHash },
  });
}

async function main() {
  const alice = await upsertUser("alice@example.com", "Alice");
  const bob = await upsertUser("bob@example.com", "Bob");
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
