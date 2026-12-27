"use client";
import { resetPassword } from "@/app/actions/agency";
import { CreateSecret, ModalButton } from "@/components/ui";
export const ResetPassword = ({ id, name, clients }: { id: string; name: string; clients: number }) => <ModalButton label="Reset password" title={`Reset password for ${name}`}>{() => <CreateSecret action={resetPassword} submit="Create link" label="Password link" prefixOrigin note="Send it to them yourself, in a chat or call you trust. It works once, for one hour.">
  <input type="hidden" name="user" value={id} /><p>They choose a new password with this link{clients > 1 && <>, and it counts for all {clients} brands they work for</>}. Their devices are then signed out, sign-in codes are turned off, and a PIN for shared screens has to be set again.</p>
  <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" name="lock" className="mt-1" /><span><span className="font-medium">Stop the old password now</span><span className="hint block">For a lost phone or a leaked password. They&apos;re signed out at once and can&apos;t get in until they use the link.</span></span></label></CreateSecret>}</ModalButton>;
