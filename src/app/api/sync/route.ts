import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { addDays } from "date-fns";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { gymId } = session.user;

  try {
    const [members, plans, attendance, payments] = await Promise.all([
      prisma.member.findMany({
        where: { gymId },
        include: { currentPlan: true },
        orderBy: { fullName: "asc" },
      }),
      prisma.plan.findMany({
        where: { gymId },
        orderBy: { name: "asc" },
      }),
      prisma.attendance.findMany({
        where: { member: { gymId } },
        orderBy: { checkIn: "desc" },
        take: 500,
      }),
      prisma.payment.findMany({
        where: { member: { gymId } },
        orderBy: { paymentDate: "desc" },
        take: 500,
      }),
    ]);

    // Fetch gym settings if any
    const gym = await prisma.gym.findUnique({
      where: { id: gymId },
    });

    return NextResponse.json({
      members,
      plans,
      attendance,
      payments,
      settings: gym ? { gymName: gym.name, location: gym.location, logoUrl: gym.logoUrl } : {},
    });
  } catch (error: any) {
    console.error("Sync pull error:", error);
    return NextResponse.json({ error: "Failed to pull sync data" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { gymId } = session.user;

  try {
    const { items } = (await req.json()) as { items: Array<any> };
    const processedIds: string[] = [];

    if (items && Array.isArray(items)) {
      for (const item of items) {
        const { entityType, action, payload } = item;

        try {
          if (entityType === "members") {
            if (action === "create") {
              const lastMember = await prisma.member.findFirst({
                where: { gymId },
                orderBy: { memberId: "desc" },
              });
              const nextMemberId = payload.memberId || (lastMember ? lastMember.memberId + 1 : 1001);

              let expiryDate = payload.expiryDate ? new Date(payload.expiryDate) : null;
              if (!expiryDate && payload.currentPlanId) {
                const plan = await prisma.plan.findUnique({ where: { id: payload.currentPlanId } });
                if (plan) expiryDate = addDays(new Date(), plan.duration);
              }

              await prisma.member.upsert({
                where: { id: payload.id },
                create: {
                  id: payload.id,
                  memberId: nextMemberId,
                  fullName: payload.fullName,
                  phoneNumber: payload.phoneNumber || null,
                  photoUrl: payload.photoUrl || null,
                  age: payload.age ? parseInt(payload.age) : null,
                  gender: payload.gender || null,
                  status: payload.status || "ACTIVE",
                  gymId,
                  currentPlanId: payload.currentPlanId || null,
                  expiryDate,
                  registrationDate: payload.registrationDate ? new Date(payload.registrationDate) : new Date(),
                },
                update: {
                  fullName: payload.fullName,
                  phoneNumber: payload.phoneNumber || null,
                  photoUrl: payload.photoUrl || null,
                  status: payload.status || "ACTIVE",
                  currentPlanId: payload.currentPlanId || null,
                  expiryDate,
                },
              });
            } else if (action === "update") {
              await prisma.member.update({
                where: { id: payload.id },
                data: {
                  fullName: payload.fullName,
                  phoneNumber: payload.phoneNumber || null,
                  photoUrl: payload.photoUrl || null,
                  status: payload.status,
                  currentPlanId: payload.currentPlanId || null,
                  expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : undefined,
                },
              });
            } else if (action === "delete") {
              await prisma.member.delete({
                where: { id: payload.id },
              }).catch(() => null); // Ignore if already deleted
            }
          } else if (entityType === "plans") {
            if (action === "create" || action === "update") {
              await prisma.plan.upsert({
                where: { id: payload.id },
                create: {
                  id: payload.id,
                  name: payload.name,
                  duration: parseInt(payload.duration),
                  price: parseFloat(payload.price),
                  isActive: payload.isActive ?? true,
                  gymId,
                },
                update: {
                  name: payload.name,
                  duration: parseInt(payload.duration),
                  price: parseFloat(payload.price),
                  isActive: payload.isActive ?? true,
                },
              });
            } else if (action === "delete") {
              await prisma.plan.delete({ where: { id: payload.id } }).catch(() => null);
            }
          } else if (entityType === "attendance") {
            if (action === "create") {
              await prisma.attendance.create({
                data: {
                  id: payload.id,
                  memberId: payload.memberId,
                  checkIn: payload.checkIn ? new Date(payload.checkIn) : new Date(),
                },
              }).catch(() => null);
            }
          } else if (entityType === "payments") {
            if (action === "create") {
              await prisma.payment.create({
                data: {
                  id: payload.id,
                  amount: parseFloat(payload.amount),
                  paymentMethod: payload.paymentMethod || "Cash",
                  notes: payload.notes || null,
                  memberId: payload.memberId,
                  planId: payload.planId,
                  startDate: payload.startDate ? new Date(payload.startDate) : new Date(),
                  expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : new Date(),
                },
              }).catch(() => null);
            }
          }

          processedIds.push(item.id);
        } catch (itemErr) {
          console.error(`Error processing sync item ${item.id}:`, itemErr);
        }
      }
    }

    // Pull refreshed snapshot after applying changes
    const [members, plans, attendance, payments] = await Promise.all([
      prisma.member.findMany({
        where: { gymId },
        include: { currentPlan: true },
        orderBy: { fullName: "asc" },
      }),
      prisma.plan.findMany({
        where: { gymId },
        orderBy: { name: "asc" },
      }),
      prisma.attendance.findMany({
        where: { member: { gymId } },
        orderBy: { checkIn: "desc" },
        take: 500,
      }),
      prisma.payment.findMany({
        where: { member: { gymId } },
        orderBy: { paymentDate: "desc" },
        take: 500,
      }),
    ]);

    return NextResponse.json({
      success: true,
      processedIds,
      remoteData: {
        members,
        plans,
        attendance,
        payments,
      },
    });
  } catch (error: any) {
    console.error("Sync push error:", error);
    return NextResponse.json({ error: "Failed to process sync push" }, { status: 500 });
  }
}
