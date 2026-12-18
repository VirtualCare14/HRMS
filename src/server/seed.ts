import bcrypt from "bcryptjs";
import { count } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  announcements,
  attendanceRecords,
  attendanceRegularizations,
  auditLogs,
  biometricDevices,
  branches,
  departments,
  designations,
  employeeDocuments,
  employees,
  employmentHistory,
  holidays,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  notifications,
  roles,
  rosterAssignments,
  shiftChangeRequests,
  shifts,
  tenants,
  users,
} from "../db/schema.ts";
import { DEFAULT_ROLE_DEFINITIONS } from "./permissions.ts";

let seedPromise: Promise<void> | null = null;
let seededChecked = false;

function formatDateOffset(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export async function ensureSeeded(): Promise<void> {
  // Demo seeding is strictly development-only and opt-in; never runs in production
  if (process.env.NODE_ENV === "production" || process.env.ENABLE_DEMO_SEED !== "true") {
    seededChecked = true;
    return;
  }
  if (seededChecked) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const [{ value: tenantCount }] = await db
        .select({ value: count() })
        .from(tenants);

      if (Number(tenantCount) > 0) {
        seededChecked = true;
        return;
      }

      const passwordHash = await bcrypt.hash("Demo@2026", 10);

      // 1. Create Demo Tenants
      const [strata] = await db
        .insert(tenants)
        .values({
          name: "Strata Labs",
          workspaceCode: "STRATA",
          subdomain: "strata",
          industry: "Enterprise Software",
          website: "https://strata.demo",
          email: "people@strata.demo",
          phone: "+1 (415) 890-4410",
          address: "548 Market St, San Francisco, CA 94104",
          timezone: "America/Los_Angeles",
          workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
          weeklyOffs: ["Sat", "Sun"],
          status: "active",
          isDemo: true,
        })
        .returning();

      const [meridian] = await db
        .insert(tenants)
        .values({
          name: "Meridian Logistics",
          workspaceCode: "MERIDIAN",
          subdomain: "meridian",
          industry: "Global Supply Chain",
          website: "https://meridian.demo",
          email: "hr@meridian.demo",
          phone: "+65 6789 2210",
          address: "10 Marina Boulevard, Singapore 018983",
          timezone: "Asia/Singapore",
          workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
          weeklyOffs: ["Sun"],
          status: "active",
          isDemo: true,
        })
        .returning();

      // 2. Seed Roles for Strata Labs & Meridian Logistics
      const strataRoles: Record<string, number> = {};
      for (const def of DEFAULT_ROLE_DEFINITIONS) {
        const [r] = await db
          .insert(roles)
          .values({
            tenantId: strata.id,
            name: def.name,
            slug: def.slug,
            description: def.description,
            isSystem: true,
            permissions: def.permissions,
          })
          .returning();
        strataRoles[def.slug] = r.id;
      }

      const meridianRoles: Record<string, number> = {};
      for (const def of DEFAULT_ROLE_DEFINITIONS) {
        const [r] = await db
          .insert(roles)
          .values({
            tenantId: meridian.id,
            name: def.name,
            slug: def.slug,
            description: def.description,
            isSystem: true,
            permissions: def.permissions,
          })
          .returning();
        meridianRoles[def.slug] = r.id;
      }

      // 3. Branches for Strata Labs
      const [sfBranch, sgBranch, ldnBranch] = await db
        .insert(branches)
        .values([
          {
            tenantId: strata.id,
            name: "San Francisco HQ",
            code: "SFO-01",
            city: "San Francisco",
            country: "United States",
            address: "548 Market St, Suite 400",
            timezone: "America/Los_Angeles",
            isHeadquarters: true,
          },
          {
            tenantId: strata.id,
            name: "Singapore Hub",
            code: "SIN-02",
            city: "Singapore",
            country: "Singapore",
            address: "1 Raffles Place, Tower 2",
            timezone: "Asia/Singapore",
            isHeadquarters: false,
          },
          {
            tenantId: strata.id,
            name: "London Studio",
            code: "LDN-03",
            city: "London",
            country: "United Kingdom",
            address: "30 St Mary Axe",
            timezone: "Europe/London",
            isHeadquarters: false,
          },
        ])
        .returning();

      // Branches for Meridian
      const [meridianHq] = await db
        .insert(branches)
        .values([
          {
            tenantId: meridian.id,
            name: "Marina Bay Command",
            code: "SIN-HQ",
            city: "Singapore",
            country: "Singapore",
            address: "10 Marina Blvd",
            timezone: "Asia/Singapore",
            isHeadquarters: true,
          },
        ])
        .returning();

      // 4. Departments for Strata Labs
      const [deptPeople, deptEng, deptProduct, deptOps] = await db
        .insert(departments)
        .values([
          {
            tenantId: strata.id,
            branchId: sfBranch.id,
            name: "People & HR",
            code: "HR",
            description: "Talent operations, compliance, and organizational culture.",
          },
          {
            tenantId: strata.id,
            branchId: sfBranch.id,
            name: "Engineering",
            code: "ENG",
            description: "Core platform infrastructure, cloud architecture, and security.",
          },
          {
            tenantId: strata.id,
            branchId: ldnBranch.id,
            name: "Product Design",
            code: "PRD",
            description: "Design systems, user research, and product architecture.",
          },
          {
            tenantId: strata.id,
            branchId: sgBranch.id,
            name: "Operations",
            code: "OPS",
            description: "Enterprise onboarding, customer reliability, and finance ops.",
          },
        ])
        .returning();

      const [meridianOpsDept] = await db
        .insert(departments)
        .values([
          {
            tenantId: meridian.id,
            branchId: meridianHq.id,
            name: "Fleet & Logistics",
            code: "FLT",
            description: "Regional dispatch and port terminal operations.",
          },
        ])
        .returning();

      // 5. Designations
      const [
        desigHrDir,
        desigEngMgr,
        desigStaffEng,
        desigSrEng,
        desigProdLead,
        desigProdDes,
        desigOpsAnalyst,
        desigHrExec,
      ] = await db
        .insert(designations)
        .values([
          { tenantId: strata.id, departmentId: deptPeople.id, title: "VP of People Operations", level: "L7" },
          { tenantId: strata.id, departmentId: deptEng.id, title: "Director of Engineering", level: "L6" },
          { tenantId: strata.id, departmentId: deptEng.id, title: "Staff Software Engineer", level: "L5" },
          { tenantId: strata.id, departmentId: deptEng.id, title: "Senior Backend Engineer", level: "L4" },
          { tenantId: strata.id, departmentId: deptProduct.id, title: "Head of Product Design", level: "L6" },
          { tenantId: strata.id, departmentId: deptProduct.id, title: "Senior Product Designer", level: "L4" },
          { tenantId: strata.id, departmentId: deptOps.id, title: "Operations Analyst", level: "L3" },
          { tenantId: strata.id, departmentId: deptPeople.id, title: "People Partner", level: "L4" },
        ])
        .returning();

      const [meridianDesig] = await db
        .insert(designations)
        .values([
          { tenantId: meridian.id, departmentId: meridianOpsDept.id, title: "Operations Director", level: "L6" },
        ])
        .returning();

      // 6. Demo Users
      const [uSuperAdmin, uOrgAdmin, uManager, uEmployee, uOpsAnalyst, uHrExec] = await db
        .insert(users)
        .values([
          {
            uid: "demo-superadmin-uid",
            tenantId: strata.id,
            roleId: strataRoles.super_admin,
            email: "superadmin@stratahr.io",
            mobile: "+14155550100",
            passwordHash,
            fullName: "Elena Vance",
            avatarUrl: "/src/assets/images/avatar_hr_director_1795158273363.jpg",
            isActive: true,
            isDemo: true,
          },
          {
            uid: "demo-orgadmin-uid",
            tenantId: strata.id,
            roleId: strataRoles.org_admin,
            email: "admin@strata.demo",
            mobile: "+14155550101",
            passwordHash,
            fullName: "Claire Lin",
            avatarUrl: "/src/assets/images/avatar_hr_director_1795158273363.jpg",
            isActive: true,
            isDemo: true,
          },
          {
            uid: "demo-manager-uid",
            tenantId: strata.id,
            roleId: strataRoles.department_manager,
            email: "manager@strata.demo",
            mobile: "+14155550102",
            passwordHash,
            fullName: "Rohan Mehta",
            avatarUrl: "/src/assets/images/avatar_eng_manager_1795158272322.jpg",
            isActive: true,
            isDemo: true,
          },
          {
            uid: "demo-employee-uid",
            tenantId: strata.id,
            roleId: strataRoles.employee,
            email: "employee@strata.demo",
            mobile: "+14155550103",
            passwordHash,
            fullName: "Amara Okafor",
            avatarUrl: "/src/assets/images/avatar_product_lead_1795158273869.jpg",
            isActive: true,
            isDemo: true,
          },
          {
            uid: "demo-ops-uid",
            tenantId: strata.id,
            roleId: strataRoles.employee,
            email: "lucas.meyer@strata.demo",
            mobile: "+6581234567",
            passwordHash,
            fullName: "Lucas Meyer",
            avatarUrl: "/src/assets/images/avatar_ops_analyst_1795158273493.jpg",
            isActive: true,
            isDemo: true,
          },
          {
            uid: "demo-hrexec-uid",
            tenantId: strata.id,
            roleId: strataRoles.hr_executive,
            email: "maya.patel@strata.demo",
            mobile: "+14155550105",
            passwordHash,
            fullName: "Maya Patel",
            isActive: true,
            isDemo: true,
          },
        ])
        .returning();

      // Meridian user
      const [uMeridianAdmin] = await db
        .insert(users)
        .values({
          uid: "demo-meridian-admin-uid",
          tenantId: meridian.id,
          roleId: meridianRoles.org_admin,
          email: "admin@meridian.demo",
          mobile: "+6590011223",
          passwordHash,
          fullName: "Daniel Tan",
          isActive: true,
          isDemo: true,
        })
        .returning();

      // 7. Employees for Strata Labs (10 employees with hierarchy)
      const [empClaire] = await db
        .insert(employees)
        .values({
          tenantId: strata.id,
          userId: uOrgAdmin.id,
          employeeCode: "STR-1001",
          fullName: "Claire Lin",
          email: "admin@strata.demo",
          phone: "+1 (415) 555-0101",
          dob: "1987-04-12",
          gender: "Female",
          address: "712 Steiner St, San Francisco, CA",
          avatarUrl: "/src/assets/images/avatar_hr_director_1795158273363.jpg",
          dateOfJoining: "2021-02-15",
          branchId: sfBranch.id,
          departmentId: deptPeople.id,
          designationId: desigHrDir.id,
          employmentType: "full_time",
          employmentStatus: "active",
          confirmationDate: "2021-08-15",
          isDemo: true,
        })
        .returning();

      const [empRohan, empAmara, empLucas, empMaya] = await db
        .insert(employees)
        .values([
          {
            tenantId: strata.id,
            userId: uManager.id,
            employeeCode: "STR-1002",
            fullName: "Rohan Mehta",
            email: "manager@strata.demo",
            phone: "+1 (415) 555-0102",
            dob: "1989-09-22",
            gender: "Male",
            address: "240 King St, San Francisco, CA",
            avatarUrl: "/src/assets/images/avatar_eng_manager_1795158272322.jpg",
            dateOfJoining: "2021-06-01",
            branchId: sfBranch.id,
            departmentId: deptEng.id,
            designationId: desigEngMgr.id,
            reportingManagerId: empClaire.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2021-12-01",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            userId: uEmployee.id,
            employeeCode: "STR-1003",
            fullName: "Amara Okafor",
            email: "employee@strata.demo",
            phone: "+44 20 7946 0192",
            dob: "1993-01-18",
            gender: "Female",
            address: "14 Clerkenwell Rd, London",
            avatarUrl: "/src/assets/images/avatar_product_lead_1795158273869.jpg",
            dateOfJoining: "2022-03-10",
            branchId: ldnBranch.id,
            departmentId: deptProduct.id,
            designationId: desigProdLead.id,
            reportingManagerId: empClaire.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2022-09-10",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            userId: uOpsAnalyst.id,
            employeeCode: "STR-1004",
            fullName: "Lucas Meyer",
            email: "lucas.meyer@strata.demo",
            phone: "+65 8123 4567",
            dob: "1995-11-03",
            gender: "Male",
            address: "42 Robinson Rd, Singapore",
            avatarUrl: "/src/assets/images/avatar_ops_analyst_1795158273493.jpg",
            dateOfJoining: "2023-07-17",
            branchId: sgBranch.id,
            departmentId: deptOps.id,
            designationId: desigOpsAnalyst.id,
            reportingManagerId: empClaire.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2024-01-17",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            userId: uHrExec.id,
            employeeCode: "STR-1005",
            fullName: "Maya Patel",
            email: "maya.patel@strata.demo",
            phone: "+1 (415) 555-0105",
            dob: "1994-06-29",
            gender: "Female",
            address: "880 Harrison St, San Francisco, CA",
            dateOfJoining: "2023-01-09",
            branchId: sfBranch.id,
            departmentId: deptPeople.id,
            designationId: desigHrExec.id,
            reportingManagerId: empClaire.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2023-07-09",
            isDemo: true,
          },
        ])
        .returning();

      // Direct reports under Rohan Mehta (Engineering) and Amara Okafor (Product Design)
      const moreEmployees = await db
        .insert(employees)
        .values([
          {
            tenantId: strata.id,
            employeeCode: "STR-1006",
            fullName: "Liam Vance",
            email: "liam.vance@strata.demo",
            phone: "+1 (415) 555-0106",
            dob: "1991-05-14",
            gender: "Male",
            address: "1100 Folsom St, San Francisco, CA",
            dateOfJoining: "2022-08-01",
            branchId: sfBranch.id,
            departmentId: deptEng.id,
            designationId: desigStaffEng.id,
            reportingManagerId: empRohan.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2023-02-01",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            employeeCode: "STR-1007",
            fullName: "Hannah Park",
            email: "hannah.park@strata.demo",
            phone: "+1 (415) 555-0107",
            dob: "1996-03-08",
            gender: "Female",
            address: "450 Sutter St, San Francisco, CA",
            dateOfJoining: "2024-04-15",
            branchId: sfBranch.id,
            departmentId: deptEng.id,
            designationId: desigSrEng.id,
            reportingManagerId: empRohan.id,
            employmentType: "full_time",
            employmentStatus: "active",
            confirmationDate: "2024-10-15",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            employeeCode: "STR-1008",
            fullName: "Noah Alverez",
            email: "noah.alverez@strata.demo",
            phone: "+1 (415) 555-0108",
            dob: "1997-12-02",
            gender: "Male",
            address: "1200 Bryant St, San Francisco, CA",
            dateOfJoining: "2026-09-01",
            branchId: sfBranch.id,
            departmentId: deptEng.id,
            designationId: desigSrEng.id,
            reportingManagerId: empRohan.id,
            employmentType: "full_time",
            employmentStatus: "probation",
            probationEndDate: "2027-03-01",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            employeeCode: "STR-1009",
            fullName: "Sofia Rossi",
            email: "sofia.rossi@strata.demo",
            phone: "+44 20 7946 0821",
            dob: "1994-08-19",
            gender: "Female",
            address: "88 Shoreditch High St, London",
            dateOfJoining: "2024-01-22",
            branchId: ldnBranch.id,
            departmentId: deptProduct.id,
            designationId: desigProdDes.id,
            reportingManagerId: empAmara.id,
            employmentType: "full_time",
            employmentStatus: "on_leave",
            confirmationDate: "2024-07-22",
            isDemo: true,
          },
          {
            tenantId: strata.id,
            employeeCode: "STR-1010",
            fullName: "Kenji Sato",
            email: "kenji.sato@strata.demo",
            phone: "+65 9234 5511",
            dob: "1992-10-25",
            gender: "Male",
            address: "18 Tanjong Pagar, Singapore",
            dateOfJoining: "2025-05-12",
            branchId: sgBranch.id,
            departmentId: deptOps.id,
            designationId: desigOpsAnalyst.id,
            reportingManagerId: empRohan.id,
            employmentType: "contract",
            employmentStatus: "active",
            isDemo: true,
          },
        ])
        .returning();

      const allStrataEmployees = [empClaire, empRohan, empAmara, empLucas, empMaya, ...moreEmployees];

      // Meridian employee
      await db.insert(employees).values({
        tenantId: meridian.id,
        userId: uMeridianAdmin.id,
        employeeCode: "MER-2001",
        fullName: "Daniel Tan",
        email: "admin@meridian.demo",
        phone: "+65 9001 1223",
        dateOfJoining: "2020-11-01",
        branchId: meridianHq.id,
        departmentId: meridianOpsDept.id,
        designationId: meridianDesig.id,
        employmentType: "full_time",
        employmentStatus: "active",
        isDemo: true,
      });

      // Employee documents & employment history for demo richness
      await db.insert(employeeDocuments).values([
        {
          tenantId: strata.id,
          employeeId: empAmara.id,
          category: "identity",
          title: "Passport Verification",
          fileName: "amara_okafor_passport.pdf",
          fileUrl: "#document-amara-passport",
          fileSize: "412 KB",
          verified: true,
          uploadedBy: uOrgAdmin.id,
        },
        {
          tenantId: strata.id,
          employeeId: empAmara.id,
          category: "employment",
          title: "Signed Employment Contract",
          fileName: "strata_employment_agreement_str1003.pdf",
          fileUrl: "#document-amara-contract",
          fileSize: "285 KB",
          verified: true,
          uploadedBy: uOrgAdmin.id,
        },
        {
          tenantId: strata.id,
          employeeId: empRohan.id,
          category: "educational",
          title: "M.S. Computer Science Degree",
          fileName: "rohan_mehta_degree_cert.pdf",
          fileUrl: "#document-rohan-degree",
          fileSize: "620 KB",
          verified: true,
          uploadedBy: uManager.id,
        },
      ]);

      await db.insert(employmentHistory).values([
        {
          tenantId: strata.id,
          employeeId: empRohan.id,
          eventType: "hired",
          description: "Joined Strata Labs as Senior Backend Engineer",
          newValue: "Senior Backend Engineer · Engineering",
          effectiveDate: "2021-06-01",
          createdBy: uOrgAdmin.id,
        },
        {
          tenantId: strata.id,
          employeeId: empRohan.id,
          eventType: "promoted",
          description: "Promoted to Director of Engineering",
          previousValue: "Staff Software Engineer (L5)",
          newValue: "Director of Engineering (L6)",
          effectiveDate: "2024-04-01",
          createdBy: uOrgAdmin.id,
        },
        {
          tenantId: strata.id,
          employeeId: empAmara.id,
          eventType: "hired",
          description: "Joined London Studio as Head of Product Design",
          newValue: "Head of Product Design · Product Design",
          effectiveDate: "2022-03-10",
          createdBy: uOrgAdmin.id,
        },
      ]);

      // 8. Shifts
      const [shiftDay, shiftEmea, shiftNight, shiftFlex] = await db
        .insert(shifts)
        .values([
          {
            tenantId: strata.id,
            name: "Core Day Shift",
            code: "DAY-09",
            shiftType: "fixed",
            startTime: "09:00",
            endTime: "18:00",
            breakMinutes: 60,
            graceMinutes: 15,
            lateAfterMinutes: 15,
            earlyDepartureMinutes: 15,
            isOvernight: false,
          },
          {
            tenantId: strata.id,
            name: "EMEA Overlap Shift",
            code: "EMEA-13",
            shiftType: "rotational",
            startTime: "13:00",
            endTime: "22:00",
            breakMinutes: 60,
            graceMinutes: 15,
            lateAfterMinutes: 20,
            earlyDepartureMinutes: 15,
            isOvernight: false,
          },
          {
            tenantId: strata.id,
            name: "Night Operations",
            code: "NGT-22",
            shiftType: "rotational",
            startTime: "22:00",
            endTime: "06:00",
            breakMinutes: 45,
            graceMinutes: 15,
            lateAfterMinutes: 15,
            earlyDepartureMinutes: 15,
            isOvernight: true,
          },
          {
            tenantId: strata.id,
            name: "Flexible Engineering",
            code: "FLX-10",
            shiftType: "flexible",
            startTime: "10:00",
            endTime: "19:00",
            breakMinutes: 60,
            graceMinutes: 30,
            lateAfterMinutes: 30,
            earlyDepartureMinutes: 20,
            isOvernight: false,
          },
        ])
        .returning();

      // 9. Roster assignments for current week (-3 to +5 days)
      const rosterRows = [];
      for (let d = -3; d <= 5; d++) {
        const dateStr = formatDateOffset(d);
        for (let idx = 0; idx < allStrataEmployees.length; idx++) {
          const emp = allStrataEmployees[idx];
          const assignedShift =
            idx % 4 === 1 ? shiftFlex : idx % 4 === 2 ? shiftEmea : idx === 9 ? shiftNight : shiftDay;
          rosterRows.push({
            tenantId: strata.id,
            employeeId: emp.id,
            shiftId: assignedShift.id,
            rosterDate: dateStr,
            status: d < 0 ? "completed" : "scheduled",
          });
        }
      }
      await db.insert(rosterAssignments).values(rosterRows);

      await db.insert(shiftChangeRequests).values([
        {
          tenantId: strata.id,
          employeeId: moreEmployees[0].id, // Liam Vance
          currentShiftId: shiftDay.id,
          requestedShiftId: shiftFlex.id,
          effectiveDate: formatDateOffset(2),
          reason: "Coordinating architecture review with Tokyo infrastructure partners.",
          status: "pending",
        },
        {
          tenantId: strata.id,
          employeeId: empLucas.id,
          currentShiftId: shiftEmea.id,
          requestedShiftId: shiftDay.id,
          effectiveDate: formatDateOffset(3),
          reason: "Rotating back to APAC core morning window.",
          status: "pending",
        },
      ]);

      // 10. Attendance records (last 10 days including today)
      const attendanceRows = [];
      for (let d = -9; d <= 0; d++) {
        const dateStr = formatDateOffset(d);
        const dayOfWeek = new Date(dateStr + "T12:00:00Z").getUTCDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) continue;

        for (let idx = 0; idx < allStrataEmployees.length; idx++) {
          const emp = allStrataEmployees[idx];
          // Make Sofia Rossi on_leave today
          if (d === 0 && emp.employeeCode === "STR-1009") {
            attendanceRows.push({
              tenantId: strata.id,
              employeeId: emp.id,
              attendanceDate: dateStr,
              shiftId: shiftEmea.id,
              status: "on_leave",
              firstIn: null,
              lastOut: null,
              breakMinutes: 0,
              workingHours: "0.00",
              isMissingPunch: false,
              isEarlyDeparture: false,
              source: "manual",
              notes: "Approved Earned Leave",
            });
            continue;
          }
          // Make Noah Alverez absent today for realistic KPI distribution
          if (d === 0 && emp.employeeCode === "STR-1008") {
            attendanceRows.push({
              tenantId: strata.id,
              employeeId: emp.id,
              attendanceDate: dateStr,
              shiftId: shiftFlex.id,
              status: "absent",
              firstIn: null,
              lastOut: null,
              breakMinutes: 0,
              workingHours: "0.00",
              isMissingPunch: true,
              isEarlyDeparture: false,
              source: "web_punch",
              notes: "No punch recorded",
            });
            continue;
          }
          const isLate = (idx + Math.abs(d)) % 7 === 0;
          const isHalf = d !== 0 && idx === 6 && d === -2;
          attendanceRows.push({
            tenantId: strata.id,
            employeeId: emp.id,
            attendanceDate: dateStr,
            shiftId: shiftDay.id,
            status: isHalf ? "half_day" : isLate ? "late" : "present",
            firstIn: isLate ? "09:28" : "08:56",
            lastOut: d === 0 && emp.id === empAmara.id ? null : isHalf ? "13:15" : "18:08",
            breakMinutes: isHalf ? 0 : 60,
            workingHours: d === 0 && emp.id === empAmara.id ? "4.50" : isHalf ? "4.25" : isLate ? "7.67" : "8.20",
            isMissingPunch: false,
            isEarlyDeparture: isHalf,
            source: idx % 3 === 0 ? "web_punch" : "manual",
          });
        }
      }
      await db.insert(attendanceRecords).values(attendanceRows);

      // Attendance regularizations
      await db.insert(attendanceRegularizations).values([
        {
          tenantId: strata.id,
          employeeId: moreEmployees[1].id, // Hannah Park
          attendanceDate: formatDateOffset(-2),
          requestedIn: "09:00",
          requestedOut: "18:10",
          reason: "Badge scanner at SFO Building B was offline during afternoon exit.",
          status: "pending",
        },
        {
          tenantId: strata.id,
          employeeId: empAmara.id,
          attendanceDate: formatDateOffset(-1),
          requestedIn: "09:05",
          requestedOut: "18:00",
          reason: "Client workshop offsite in Soho; missed evening check-out.",
          status: "pending",
        },
      ]);

      // 11. Biometric Devices (Explicitly Pending Configuration — no fake connected hardware!)
      await db.insert(biometricDevices).values([
        {
          tenantId: strata.id,
          branchId: sfBranch.id,
          deviceName: "SFO Lobby FacePass Pro",
          deviceIdentifier: "ZKT-SFO-4401",
          brand: "ZKTeco",
          model: "SpeedFace V5L",
          integrationMode: "api",
          endpointUrl: "",
          hasCredentials: false,
          connectionStatus: "pending_configuration",
          mappedEmployeesCount: 0,
        },
        {
          tenantId: strata.id,
          branchId: sgBranch.id,
          deviceName: "Singapore Turnstile Reader",
          deviceIdentifier: "HIK-SIN-1082",
          brand: "Hikvision",
          model: "DS-K1T671M",
          integrationMode: "local_agent",
          endpointUrl: "",
          hasCredentials: false,
          connectionStatus: "pending_configuration",
          mappedEmployeesCount: 0,
        },
      ]);

      // 12. Holidays
      await db.insert(holidays).values([
        {
          tenantId: strata.id,
          name: "Thanksgiving Day",
          holidayDate: formatDateOffset(7),
          holidayType: "public",
          description: "US Federal Holiday — San Francisco HQ closed",
        },
        {
          tenantId: strata.id,
          name: "Company Winter Recharge",
          holidayDate: formatDateOffset(36),
          holidayType: "company",
          description: "Global paid recharge day across all hubs",
        },
        {
          tenantId: strata.id,
          name: "New Year's Day",
          holidayDate: "2027-01-01",
          holidayType: "public",
          description: "Global public holiday",
        },
      ]);

      // 13. Leave Types & Balances
      const [ltCasual, ltSick, ltEarned, ltUnpaid] = await db
        .insert(leaveTypes)
        .values([
          {
            tenantId: strata.id,
            name: "Casual Leave",
            code: "CL",
            annualAllocation: "10.0",
            monthlyAccrual: "0.83",
            carryForwardLimit: "2.0",
            allowHalfDay: true,
            isPaid: true,
            requiresDocument: false,
            description: "Short-notice personal time off.",
          },
          {
            tenantId: strata.id,
            name: "Sick Leave",
            code: "SL",
            annualAllocation: "12.0",
            monthlyAccrual: "1.00",
            carryForwardLimit: "4.0",
            allowHalfDay: true,
            isPaid: true,
            requiresDocument: true,
            description: "Medical or wellness recovery days.",
          },
          {
            tenantId: strata.id,
            name: "Earned Leave",
            code: "EL",
            annualAllocation: "18.0",
            monthlyAccrual: "1.50",
            carryForwardLimit: "10.0",
            allowHalfDay: true,
            isPaid: true,
            requiresDocument: false,
            description: "Accrued annual vacation leave.",
          },
          {
            tenantId: strata.id,
            name: "Unpaid Leave",
            code: "LWP",
            annualAllocation: "30.0",
            monthlyAccrual: "0.00",
            carryForwardLimit: "0.0",
            allowHalfDay: true,
            isPaid: false,
            requiresDocument: false,
            description: "Leave without pay beyond paid balances.",
          },
        ])
        .returning();

      const balanceRows = [];
      const currentYear = new Date().getFullYear();
      for (const emp of allStrataEmployees) {
        balanceRows.push(
          {
            tenantId: strata.id,
            employeeId: emp.id,
            leaveTypeId: ltCasual.id,
            year: currentYear,
            allocated: "10.0",
            used: emp.id === empAmara.id ? "2.0" : "1.0",
            pending: emp.id === empAmara.id ? "1.0" : "0.0",
            carriedForward: "1.0",
          },
          {
            tenantId: strata.id,
            employeeId: emp.id,
            leaveTypeId: ltSick.id,
            year: currentYear,
            allocated: "12.0",
            used: "1.0",
            pending: "0.0",
            carriedForward: "0.0",
          },
          {
            tenantId: strata.id,
            employeeId: emp.id,
            leaveTypeId: ltEarned.id,
            year: currentYear,
            allocated: "18.0",
            used: emp.employeeCode === "STR-1009" ? "5.0" : "3.0",
            pending: emp.employeeCode === "STR-1006" ? "2.0" : "0.0",
            carriedForward: "4.0",
          },
          {
            tenantId: strata.id,
            employeeId: emp.id,
            leaveTypeId: ltUnpaid.id,
            year: currentYear,
            allocated: "30.0",
            used: "0.0",
            pending: "0.0",
            carriedForward: "0.0",
          }
        );
      }
      await db.insert(leaveBalances).values(balanceRows);

      // Leave Requests
      await db.insert(leaveRequests).values([
        {
          tenantId: strata.id,
          employeeId: moreEmployees[0].id, // Liam Vance (reports to Rohan)
          leaveTypeId: ltEarned.id,
          startDate: formatDateOffset(4),
          endDate: formatDateOffset(5),
          totalDays: "2.0",
          isHalfDay: false,
          reason: "Family trip to Lake Tahoe.",
          status: "pending",
          approvalLevel: 1,
        },
        {
          tenantId: strata.id,
          employeeId: empAmara.id,
          leaveTypeId: ltCasual.id,
          startDate: formatDateOffset(8),
          endDate: formatDateOffset(8),
          totalDays: "1.0",
          isHalfDay: false,
          reason: "Personal appointment in London.",
          status: "pending",
          approvalLevel: 1,
        },
        {
          tenantId: strata.id,
          employeeId: moreEmployees[3].id, // Sofia Rossi
          leaveTypeId: ltEarned.id,
          startDate: formatDateOffset(-1),
          endDate: formatDateOffset(1),
          totalDays: "3.0",
          isHalfDay: false,
          reason: "Annual autumn break in Milan.",
          status: "approved",
          approvalLevel: 1,
          reviewedBy: uOrgAdmin.id,
          reviewedAt: new Date(),
          reviewNotes: "Approved. Enjoy the break!",
        },
        {
          tenantId: strata.id,
          employeeId: moreEmployees[4].id, // Kenji Sato
          leaveTypeId: ltSick.id,
          startDate: formatDateOffset(-6),
          endDate: formatDateOffset(-6),
          totalDays: "1.0",
          isHalfDay: false,
          reason: "Dental surgery recovery.",
          status: "approved",
          approvalLevel: 1,
          reviewedBy: uManager.id,
          reviewedAt: new Date(),
        },
      ]);

      // 14. Announcements
      await db.insert(announcements).values([
        {
          tenantId: strata.id,
          title: "Q4 Hybrid Workplace & Year-End Holiday Schedule",
          content:
            "As we enter the final stretch of Q4, please review the updated regional holiday calendar and confirm any planned earned leave before December 5 so teams can plan sprint capacity smoothly.",
          audienceType: "organization",
          requiresAck: true,
          createdBy: uOrgAdmin.id,
        },
        {
          tenantId: strata.id,
          title: "Engineering On-Call Rotation & Flex Shift Guidelines",
          content:
            "Updated rotation schedules for Core Day and Flexible Engineering shifts are now live in the Roster view. Submit swap requests at least 48 hours in advance.",
          audienceType: "department",
          targetDepartmentId: deptEng.id,
          requiresAck: false,
          createdBy: uManager.id,
        },
      ]);

      // 15. Notifications
      await db.insert(notifications).values([
        {
          tenantId: strata.id,
          userId: uOrgAdmin.id,
          title: "2 pending leave requests",
          message: "Liam Vance and Amara Okafor submitted leave requests awaiting review.",
          category: "approval",
          linkPath: "/leave",
          isRead: false,
        },
        {
          tenantId: strata.id,
          userId: uOrgAdmin.id,
          title: "Biometric devices pending configuration",
          message: "2 registered terminals require vendor API credentials before sync.",
          category: "system",
          linkPath: "/attendance",
          isRead: false,
        },
        {
          tenantId: strata.id,
          userId: uManager.id,
          title: "Team regularization request",
          message: "Hannah Park requested an attendance correction for badge scanner outage.",
          category: "attendance",
          linkPath: "/workspace",
          isRead: false,
        },
        {
          tenantId: strata.id,
          userId: uEmployee.id,
          title: "Q4 Schedule Announcement",
          message: "Claire Lin posted a new company announcement requiring acknowledgement.",
          category: "announcement",
          linkPath: "/announcements",
          isRead: false,
        },
      ]);

      // 16. Audit Logs
      await db.insert(auditLogs).values([
        {
          tenantId: strata.id,
          actorUserId: uOrgAdmin.id,
          actorName: "Claire Lin",
          action: "org.initialized",
          resourceType: "tenant",
          resourceId: String(strata.id),
          details: { workspaceCode: "STRATA", branches: 3, departments: 4 },
        },
        {
          tenantId: strata.id,
          actorUserId: uOrgAdmin.id,
          actorName: "Claire Lin",
          action: "leave.reviewed",
          resourceType: "leave_request",
          resourceId: "3",
          details: { employee: "Sofia Rossi", status: "approved", days: 3 },
        },
      ]);

      seededChecked = true;
    } catch (err) {
      seedPromise = null;
      throw err;
    }
  })();

  return seedPromise;
}
