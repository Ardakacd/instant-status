import {
  Entity,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from "typeorm";
import { User } from "./user.entity";

/**
 * remover_id ended the friendship with removed_id. Invite links never expire, so without
 * this the removed person could reconnect on their own. Cleared when the remover reconnects.
 * Directional, unlike connections: the pair is not sorted.
 */
@Entity("removed_friends")
@Index("IDX_removed_friends_removed_id", ["removed_id"])
export class RemovedFriend {
  @PrimaryColumn({ type: "uuid" })
  remover_id: string;

  @PrimaryColumn({ type: "uuid" })
  removed_id: string;

  @CreateDateColumn({ type: "timestamp with time zone" })
  created_at: Date;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "remover_id" })
  remover: User;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "removed_id" })
  removed: User;
}
