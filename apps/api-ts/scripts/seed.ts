/**
 * Seed script — creates the admin user and the default workspace.
 * Idempotent: runs without errors if it already exists.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/seed.ts
 */

import {PrismaPg} from "@prisma/adapter-pg";
import {PrismaClient} from "@prisma/client";
import {Pool} from "pg";
import {CHAVE_CONFIG_IA, CONFIG_IA_PADRAO} from "../src/modules/ia-requisitos/configuracao";
import {seedWorkflowRoles, syncFuncaoNosProjetos} from "../src/utils/permissions";
import {ensureProjectDefaults} from "../src/utils/project-defaults";

const pool = new Pool({connectionString: process.env.DATABASE_URL});
const prisma = new PrismaClient({adapter: new PrismaPg(pool)});

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@plane.so";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "admin";
const ADMIN_NAME = process.env.ADMIN_NAME ?? "Admin";
const DEFAULT_USER_PASSWORD = process.env.DEFAULT_PASSWORD ?? "teste";
const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const WORKSPACE_NAME = process.env.WORKSPACE_NAME ?? "Quality Workspace";
/**
 * Workspace time zone.
 *
 * Applies to the service hours and to the dates on screen. It used to be hard-coded
 * as "America/Sao_Paulo", an hour ahead of Mato Grosso do Sul: when the
 * database was recreated, the value the administrator had chosen was lost and
 * came back wrong, without warning.
 */
const WORKSPACE_TIMEZONE = process.env.WORKSPACE_TIMEZONE ?? "America/Campo_Grande";
/**
 * Instance administrators besides `ADMIN_EMAIL`. They join as workspace
 * admin and keep whatever password they already have — the seeder runs on every
 * `docker compose up` and must not revert anyone's password.
 */
const ADMINS_EXTRAS = (process.env.EXTRA_ADMIN_EMAILS ?? "mateus@qualitysistemas.com.br")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

/**
 * Service account used by `e2e-smoke.sh` to prove rule D2
 * (Service opens a request but does not create a ticket). It used to be created by
 * hand and vanished on every database reset, breaking four smoke checks
 * with nothing actually broken.
 *
 * Outside a test environment, turn it off with `SEED_ATENDIMENTO=false`.
 */
const SEED_ATENDIMENTO = (process.env.SEED_ATENDIMENTO ?? "true") !== "false";
const ATENDIMENTO_EMAIL = process.env.ATENDIMENTO_EMAIL ?? "atendimento@quality.local";
const ATENDIMENTO_PASSWORD = process.env.ATENDIMENTO_PASSWORD ?? "atendimento";

function log(msg: string) {
  console.log(`[seed] ${msg}`);
}

/**
 * Responsible-person types from the service desk (table `tipos_responsaveis`), with the legacy id
 * preserved. Inactive ones are turned off on purpose: they still exist
 * for old records, but do not show up when registering someone. Names are kept in Portuguese (stored values, upsert key).
 */
const TIPOS_DE_RESPONSAVEL: Array<{legacyId: number; name: string; isActive?: boolean; isSystemUser?: boolean}> = [
  {legacyId: 1, name: "Chefe Setor", isActive: false},
  {legacyId: 2, name: "Prefeito (a)"},
  {legacyId: 3, name: "Secretário (a)"},
  {legacyId: 4, name: "Outros", isActive: false},
  {legacyId: 5, name: "Presidente (a)"},
  {legacyId: 6, name: "Servidor", isActive: false},
  {legacyId: 7, name: "Técnico T.I.", isSystemUser: true},
  {legacyId: 8, name: "Assessor Parlamentar"},
  {legacyId: 9, name: "Usuário do Sistema", isSystemUser: true},
];

/** Factory configuration of the instance. */
const DEFAULT_INSTANCE_CONFIG = () => ({
  // SLA: due date adjustment (elapsed hours) per priority — fully editable (C2)
  priority_sla: {urgent: -8, high: -4, medium: 0, low: 8, none: 0},
  chat: {enabled: true, api_url: "", ws_url: ""},
});

async function main() {
  log(`Starting seed...`);

  // 1. Create or update admin user
  const hash = await Bun.password.hash(ADMIN_PASSWORD, {algorithm: "bcrypt", cost: 12});

  let admin = await prisma.user.findUnique({where: {email: ADMIN_EMAIL}});
  if (admin) {
    admin = await prisma.user.update({
      where: {email: ADMIN_EMAIL},
      data: {
        password: hash,
        isSuperuser: true,
        isStaff: true,
        isInstanceAdmin: true,
        isActive: true,
        isEmailVerified: true,
        displayName: ADMIN_NAME,
        firstName: ADMIN_NAME,
        language: "pt-BR",
      },
    });
    log(`✅  Admin user updated: ${ADMIN_EMAIL}`);
  } else {
    admin = await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        username: "admin",
        password: hash,
        firstName: ADMIN_NAME,
        lastName: "",
        displayName: ADMIN_NAME,
        isSuperuser: true,
        isStaff: true,
        isInstanceAdmin: true,
        isActive: true,
        isEmailVerified: true,
        language: "pt-BR",
      },
    });
    log(`✅  Admin user created: ${ADMIN_EMAIL}`);
  }

  // 2. Create or update the Instance record (required by frontend)
  //
  // Chat/service comes ENABLED out of the box: it is part of the workflow here,
  // and leaving it off made the Service screen open with only the notice "chat
  // is not enabled". The URLs are empty on purpose — the frontend resolves
  // /chat-api and /chat-ws against the current origin, so writing a host here only breaks
  // when the system is opened through another domain.
  const existingInstance = await prisma.instance.findFirst();
  if (!existingInstance) {
    await prisma.instance.create({
      data: {
        instanceName: process.env.INSTANCE_NAME ?? "Avião",
        instanceId: `plane-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        currentVersion: "0.23-dev",
        edition: "PLANE_COMMUNITY",
        domain: "",
        isSetupDone: true,
        isSignupScreenVisited: true,
        isTelemetryEnabled: false,
        isSupportRequired: false,
        configurations: DEFAULT_INSTANCE_CONFIG(),
      },
    });
    log(`✅  Instance record created`);
  } else {
    const cfg = (existingInstance.configurations as any) ?? {};
    const padrao = DEFAULT_INSTANCE_CONFIG();
    // Only fills in what is missing: configuration adjusted by the admin is not overwritten.
    for (const [chave, valor] of Object.entries(padrao)) {
      if (cfg[chave] === undefined) cfg[chave] = valor;
    }
    // An instance created before the own branding kept the upstream name. The
    // name shows up in god-mode and in emails, so it is fixed — but only when it
    // is still the inherited default: a name chosen by the admin is left alone.
    const nomeHerdado = existingInstance.instanceName === "Plane";
    await prisma.instance.update({
      where: {id: existingInstance.id},
      data: {
        isSetupDone: true,
        isSignupScreenVisited: true,
        configurations: cfg,
        ...(nomeHerdado && {instanceName: process.env.INSTANCE_NAME ?? "Avião"}),
      },
    });
    log(`✅  Instance updated (setup done + default settings ensured)`);
  }

  // 3. Create default workspace if doesn't exist
  let workspace = await prisma.workspace.findFirst({where: {slug: WORKSPACE_SLUG}});
  if (!workspace) {
    workspace = await prisma.workspace.create({
      data: {
        name: WORKSPACE_NAME,
        slug: WORKSPACE_SLUG,
        timezone: WORKSPACE_TIMEZONE,
      },
    });
    log(`✅  Workspace created: ${WORKSPACE_NAME} (${WORKSPACE_SLUG})`);
  } else {
    log(`ℹ️   Workspace already exists: ${WORKSPACE_SLUG}`);
  }

  // 3. Add admin as workspace owner (role=20)
  const existing = await prisma.workspaceMember.findFirst({
    where: {workspaceId: workspace.id, memberId: admin.id, deletedAt: null},
  });
  if (!existing) {
    await prisma.workspaceMember.create({
      data: {workspaceId: workspace.id, memberId: admin.id, role: 20, isActive: true},
    });
    log(`✅  Admin added as workspace owner`);
  }

  // 3a. Extra instance administrators.
  // Promotes whoever already exists (including users coming from the service desk migration) and creates
  // whoever does not exist yet, with the default password — the isPasswordAutoset flag ensures
  // it stops being touched as soon as the person sets their own.
  for (const email of ADMINS_EXTRAS) {
    const existente = await prisma.user.findUnique({where: {email}});
    const extra = existente
      ? await prisma.user.update({
          where: {email},
          data: {isSuperuser: true, isStaff: true, isInstanceAdmin: true, isActive: true, isEmailVerified: true},
        })
      : await prisma.user.create({
          data: {
            email,
            username: email.split("@")[0],
            password: await Bun.password.hash(DEFAULT_USER_PASSWORD, {algorithm: "bcrypt", cost: 12}),
            firstName: email.split("@")[0],
            displayName: email.split("@")[0],
            isPasswordAutoset: true,
            isSuperuser: true,
            isStaff: true,
            isInstanceAdmin: true,
            isActive: true,
            isEmailVerified: true,
            language: "pt-BR",
          },
        });

    const vinculo = await prisma.workspaceMember.findFirst({
      where: {workspaceId: workspace.id, memberId: extra.id, deletedAt: null},
    });
    if (vinculo) {
      if (vinculo.role !== 20) {
        await prisma.workspaceMember.update({where: {id: vinculo.id}, data: {role: 20, isActive: true}});
      }
    } else {
      await prisma.workspaceMember.create({
        data: {workspaceId: workspace.id, memberId: extra.id, role: 20, isActive: true},
      });
    }
    log(`✅  Instance administrator: ${email}`);
  }

  // 3a2. Service account (level 6) for the smoke test and for demos.
  if (SEED_ATENDIMENTO) {
    const hashAtendimento = await Bun.password.hash(ATENDIMENTO_PASSWORD, {algorithm: "bcrypt", cost: 12});
    const existente = await prisma.user.findUnique({where: {email: ATENDIMENTO_EMAIL}});
    const atendente = existente
      ? await prisma.user.update({
          where: {email: ATENDIMENTO_EMAIL},
          data: {isActive: true, isEmailVerified: true},
        })
      : await prisma.user.create({
          data: {
            email: ATENDIMENTO_EMAIL,
            username: ATENDIMENTO_EMAIL.split("@")[0],
            password: hashAtendimento,
            firstName: "Atendimento",
            displayName: "Atendimento",
            isActive: true,
            isEmailVerified: true,
            // `false` on purpose: the password is known and must not be
            // overwritten by the step that resets auto-generated passwords.
            isPasswordAutoset: false,
            language: "pt-BR",
          },
        });

    const vinculoAtendimento = await prisma.workspaceMember.findFirst({
      where: {workspaceId: workspace.id, memberId: atendente.id, deletedAt: null},
    });
    if (vinculoAtendimento) {
      if (vinculoAtendimento.role !== 6) {
        await prisma.workspaceMember.update({where: {id: vinculoAtendimento.id}, data: {role: 6, isActive: true}});
      }
    } else {
      await prisma.workspaceMember.create({
        data: {workspaceId: workspace.id, memberId: atendente.id, role: 6, isActive: true},
      });
    }
    log(`✅  Service account: ${ATENDIMENTO_EMAIL}`);
  }

  // 3b. Seed configurable roles (system roles + default visibility/transitions)
  const roleIds = await seedWorkflowRoles(prisma, workspace.id);
  log(`✅  Workflow roles seeded (${Object.keys(roleIds).length} roles)`);

  // 3b-0. Requirements-gathering AI, enabled in our workspace, `avisar` mode
  // (contract, Part 2). The defaults come from the module itself, so there are never two
  // versions of the same default.
  //
  // `update: {}` on purpose: the seeder runs on every `docker compose up` and must not
  // undo what an administrator adjusted on screen. It only creates what is missing.
  await prisma.workspaceSetting.upsert({
    where: {workspaceId_key: {workspaceId: workspace.id, key: CHAVE_CONFIG_IA}},
    create: {workspaceId: workspace.id, key: CHAVE_CONFIG_IA, value: CONFIG_IA_PADRAO},
    update: {},
  });
  log(`✅  Requirements AI configuration ensured (active, mode ${CONFIG_IA_PADRAO.modo})`);

  // 3b-bis. Responsible-person types, with the same ids as the service desk (`legacy_id`) so
  // that the import of the responsible people can find them again.
  //
  // On update only `legacy_id` is reasserted: name, status and the system-user
  // flag are editable on screen and the seeder runs on every startup —
  // writing everything here would undo the administrator's adjustment on the next restart.
  for (const tipo of TIPOS_DE_RESPONSAVEL) {
    await prisma.entityContactType.upsert({
      where: {workspaceId_name: {workspaceId: workspace.id, name: tipo.name}},
      update: {legacyId: tipo.legacyId},
      create: {
        workspaceId: workspace.id,
        name: tipo.name,
        legacyId: tipo.legacyId,
        sequence: tipo.legacyId,
        isActive: tipo.isActive ?? true,
        isSystemUser: tipo.isSystemUser ?? false,
      },
    });
  }
  log(`✅  Responsible-person types: ${TIPOS_DE_RESPONSAVEL.length}`);

  // 3c. Normalize every existing project: pt-BR states, intake enabled, default labels.
  // Runs without MySQL, so the seeder (executed on every start) keeps projects correct.
  const norm = await ensureProjectDefaults(prisma, workspace.id);
  log(
    `✅  Projects normalized: ${norm.projects} project(s), ` +
      `${norm.statesRenamed} state(s) renamed, ${norm.statesCreated} created, ` +
      `${norm.intakesCreated} intake(s), ${norm.labelsCreated} label(s)`
  );

  // 3c-bis. Align the project role with the workspace one.
  //
  // The board evaluates transitions by the PROJECT role, but whoever administers
  // changes the workspace one (Settings → Members). Links created
  // by the import kept their own role, so there were people marked as
  // IT who on the board acted as Project Manager — completing tickets and sending them back
  // to Triage. This reconciles what was left behind; the member PATCH already
  // propagates from here on.
  // The misalignment shows up in two columns: the level (`role`) and the explicit link
  // with the configurable role (`workflow_role_id`). The link rules, so
  // the query also flags whoever has the right level pointing to the wrong
  // role — the case that slipped through the first fix attempt.
  const desalinhados = await prisma.$queryRaw<Array<{member_id: string; role: number}>>`
    SELECT pm.member_id, wm.role
    FROM project_members pm
    JOIN workspace_members wm ON wm.member_id = pm.member_id AND wm.workspace_id = pm.workspace_id
    LEFT JOIN workflow_roles wr ON wr.id = pm.workflow_role_id
    WHERE pm.workspace_id = ${workspace.id}::uuid
      AND pm.deleted_at IS NULL
      AND wm.is_active
      AND (pm.role <> wm.role OR wr.level IS DISTINCT FROM wm.role)
    GROUP BY pm.member_id, wm.role
  `;
  for (const {member_id, role} of desalinhados) {
    await syncFuncaoNosProjetos(prisma, workspace.id, member_id, role);
    const funcao = await prisma.workflowRole.findFirst({where: {workspaceId: workspace.id, level: role, deletedAt: null}});
    if (funcao) {
      await prisma.workspaceMember.updateMany({
        where: {workspaceId: workspace.id, memberId: member_id},
        data: {workflowRoleId: funcao.id},
      });
    }
  }
  log(`✅  Project roles aligned with the workspace one: ${desalinhados.length} user(s)`);

  // 3d. Give imported users that NEVER set their own password the default one, so
  // first logins are predictable. The seeder runs on every `docker compose up`, so
  // this MUST only touch users still flagged isPasswordAutoset — otherwise a
  // password set by the user (or reset by an admin, which clears the flag) would be
  // clobbered back to the default on the next restart ("the password does not stick").
  const importedHash = await Bun.password.hash(DEFAULT_USER_PASSWORD, {algorithm: "bcrypt", cost: 12});
  const pwReset = await prisma.user.updateMany({
    where: {
      isInstanceAdmin: false,
      deletedAt: null,
      isPasswordAutoset: true,
    },
    // does NOT touch `isActive`: whoever is turned off in the service desk, or is an external contact
    // (client, representative, candidate), comes in deactivated on purpose.
    // Turning it on here reactivated everyone on every `docker compose up`.
    data: {password: importedHash, isEmailVerified: true},
  });
  log(`✅  Auto-set (never-changed) users primed with default password "${DEFAULT_USER_PASSWORD}": ${pwReset.count} user(s)`);

  // Projects are created by the SAC migration script (one per system).
  // Seed does not create projects — run scripts/migrate-sac.ts after seeding.
  log(`ℹ️   Projects are created by migrate-sac.ts (one per system).`);

  await prisma.$disconnect();
  await pool.end();

  log("");
  log("═══════════════════════════════════════════════════════");
  log("  Seed complete!");
  log(`  Admin email:    ${ADMIN_EMAIL}`);
  log(`  Admin password: ${ADMIN_PASSWORD}`);
  log(`  Workspace:      ${WORKSPACE_NAME} (/${WORKSPACE_SLUG})`);
  log("═══════════════════════════════════════════════════════");
}

main().catch((e) => {
  console.error("Seed failed:", e);
  process.exit(1);
});
