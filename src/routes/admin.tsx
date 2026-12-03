import * as React from "react"
import { createFileRoute, notFound, useRouter } from "@tanstack/react-router"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { approvePaymentFn, listPaymentsFn, rejectPaymentFn, type AdminPayment } from "@/features/admin/admin-server"
import { useLanguage } from "@/features/i18n/language-context"

export const Route = createFileRoute("/admin")({
  // The server decides: anyone who isn't an admin gets the ordinary 404.
  loader: async () => {
    const payments = await listPaymentsFn()
    if (!payments) throw notFound()
    return payments
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: AdminPage,
})

const STATUS_VARIANT = { pending: "default", approved: "secondary", rejected: "destructive" } as const

function AdminPage() {
  const payments = Route.useLoaderData()
  const router = useRouter()
  const { t, formatBDT, formatDate } = useLanguage()
  const [review, setReview] = React.useState<{ payment: AdminPayment; action: "approve" | "reject" } | null>(null)
  const [busy, setBusy] = React.useState(false)

  const planName = (p: AdminPayment) => (p.planType === "lifetime" ? t.pricing.planLifetimeName : t.pricing.planMonthlyName)
  const fill = (text: string, p: AdminPayment) =>
    text
      .replace("{email}", p.userEmail)
      .replace("{plan}", planName(p))
      .replace("{trx}", p.trxId)
      .replace("{amount}", formatBDT(p.amountBdt))

  const confirm = async () => {
    if (!review) return
    setBusy(true)
    try {
      const fn = review.action === "approve" ? approvePaymentFn : rejectPaymentFn
      const { changed } = await fn({ data: { id: review.payment.id } })
      toast[changed ? "success" : "info"](changed ? t.admin.done : t.admin.unchanged)
      setReview(null)
      await router.invalidate()
    } catch {
      toast.error(t.admin.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="section-stack">
      <div>
        <h1 className="text-2xl">{t.admin.title}</h1>
        <p className="text-sm text-muted-foreground">{t.admin.intro}</p>
      </div>

      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.admin.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.admin.trx}</TableHead>
                <TableHead>{t.admin.plan}</TableHead>
                <TableHead>{t.admin.amount}</TableHead>
                <TableHead>{t.admin.sender}</TableHead>
                <TableHead>{t.admin.user}</TableHead>
                <TableHead>{t.admin.created}</TableHead>
                <TableHead>{t.admin.status}</TableHead>
                <TableHead>{t.admin.actions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="num font-bold">{p.trxId}</TableCell>
                  <TableCell>{planName(p)}</TableCell>
                  <TableCell className="num">{formatBDT(p.amountBdt)}</TableCell>
                  <TableCell className="num">{p.senderNumber || "—"}</TableCell>
                  <TableCell>{p.userEmail}</TableCell>
                  <TableCell>{formatDate(p.createdAt)}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[p.status]}>{t.admin[p.status]}</Badge>
                  </TableCell>
                  <TableCell>
                    {p.status === "pending" && (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => setReview({ payment: p, action: "approve" })}>
                          {t.admin.approve}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setReview({ payment: p, action: "reject" })}>
                          {t.admin.reject}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={review !== null} onOpenChange={(open) => !open && setReview(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-sm">
          {review && (
            <>
              <DialogHeader className="pr-10">
                <DialogTitle>
                  {review.action === "approve" ? t.admin.confirmApproveTitle : t.admin.confirmRejectTitle}
                </DialogTitle>
                <DialogDescription>
                  {fill(review.action === "approve" ? t.admin.confirmApproveBody : t.admin.confirmRejectBody, review.payment)}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setReview(null)} disabled={busy}>
                  {t.common.cancel}
                </Button>
                <Button variant={review.action === "approve" ? "default" : "destructive"} onClick={confirm} disabled={busy}>
                  {review.action === "approve" ? t.admin.approve : t.admin.reject}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
