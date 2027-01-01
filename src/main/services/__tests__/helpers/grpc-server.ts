import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as grpc from '@grpc/grpc-js'
import { loadSync } from '@grpc/proto-loader'

export const GREETER_PROTO = `syntax = "proto3";
package demo;
service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
  rpc CountTo (HelloRequest) returns (stream HelloReply);
  rpc Fail (HelloRequest) returns (HelloReply);
}
message HelloRequest { string name = 1; }
message HelloReply { string message = 1; }
`

/** A real gRPC server for GREETER_PROTO. SayHello echoes the x-tenant metadata. */
export async function startGreeterServer(): Promise<{ address: string; stop: () => void }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-grpc-'))
  const protoPath = path.join(dir, 'greeter.proto')
  fs.writeFileSync(protoPath, GREETER_PROTO)
  const definition = grpc.loadPackageDefinition(loadSync(protoPath)) as unknown as { demo: { Greeter: { service: grpc.ServiceDefinition } } }
  fs.rmSync(dir, { recursive: true, force: true })

  type Req = { name: string }
  type Reply = { message: string }
  const server = new grpc.Server()
  server.addService(definition.demo.Greeter.service, {
    SayHello: (call: grpc.ServerUnaryCall<Req, Reply>, done: grpc.sendUnaryData<Reply>) =>
      done(null, { message: `Hello ${call.request.name} from ${String(call.metadata.get('x-tenant')[0] ?? 'nowhere')}` }),
    CountTo: (call: grpc.ServerWritableStream<Req, Reply>) => {
      call.write({ message: 'one' })
      call.write({ message: 'two' })
      call.end()
    },
    Fail: (_call: grpc.ServerUnaryCall<Req, Reply>, done: grpc.sendUnaryData<Reply>) =>
      done({ code: grpc.status.NOT_FOUND, details: 'no such greeting' }),
  })
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, bound) => (err ? reject(err) : resolve(bound))))
  return { address: `127.0.0.1:${port}`, stop: () => server.forceShutdown() }
}
