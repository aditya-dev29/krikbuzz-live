const {TestEnvironment}=require('jest-environment-node')
// BSON checks native Map identity when encoding MongoDB handshake metadata.
module.exports=class extends TestEnvironment {
 async setup(){await super.setup();Object.assign(this.global,{nativeMongo:require('mongodb')})}
}

