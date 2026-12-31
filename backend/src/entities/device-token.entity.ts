import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from "typeorm";
import { User } from "./user.entity";

export enum Platform {
  IOS = "iOS",
  ANDROID = "Android",
}

@Entity("device_tokens")
// One row per physical device: a token has exactly one owner, a user may have many devices.
@Index("UQ_device_tokens_token", ["token"], { unique: true })
@Index("IDX_device_tokens_user_id", ["user_id"])
export class DeviceToken {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  user_id: string;

  @Column({ type: "varchar", length: 500 })
  token: string;

  @Column({
    type: "enum",
    enum: Platform,
  })
  platform: Platform;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => User, (user) => user.deviceTokens, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;
}
