import { repoProblems } from "./repo.mjs";

const { problems, variables } = repoProblems();
if (problems.length) {
  console.error(
    `env:check: ${problems.length} problem(s):\n${problems.join("\n")}\nSee docs/deploy.md.`,
  );
  process.exit(1);
}
console.log(
  `env:check: ${variables} variables, and the setup in docs/deploy.md, all documented.`,
);
